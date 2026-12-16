/**
 * U-014 — رمز نقل ترخيص موقّع من الجهاز الأصلي، بلا خادم
 * =======================================================
 * اللي كان موجود: عدّاد نقلات مختوم + إلغاء تفعيل محلي. اللي كان ناقص:
 * إثبات إن الأصلي اتعطّل فعلاً، وعدّاد يمشي مع النقلة لجهاز جديد، ورفض
 * إعادة استعمال نفس النقلة.
 *
 * الآلية (بمفتاح Keystore الموجود، بلا مفاتيح جديدة مكشوفة):
 *  ١) الإصدار على الأصلي: العدّاد بيزيد أولاً، و«شاهد تعطيل» مختوم
 *     (Documents + مرآة) بيتكتب، وبعدين الرمز بيطلع موقّعًا بمفتاح
 *     Keystore الأصلي. التفعيل بنفس الكود على الأصلي بيترفض طول ما
 *     الشاهد قائم — التعطيل عند الإصدار، مش وعد عند الاستعمال.
 *  ٢) الحمولة الموقعة: بصمة الكود (مش الكود)، هوية الأصلي، عدّاد
 *     النقلات بعد الزيادة، معرّف رمز عشوائي، إصدار وانتهاء (٣٠ يوم).
 *     المفتاح العام SPKI مرفق عشان الجديد يتحقق ECDSA P-256 محليًا.
 *  ٣) الاستعمال على الجديد: لازم كود الترخيص نفسه (الرمز وحده ما يفعّلش)،
 *     التوقيع والانتهاء وبصمة الكود والعدّاد (≤ الحد) بيتفحصوا، والرمز
 *     بيتسجل «مستعمل» في سجل مختوم (Documents + مرآة) فإعادة استعماله على
 *     نفس الجهاز مرفوضة، وعدّاد الجديد بيترفع لعدّاد الرمز على الأقل
 *     فالسلسلة الصادقة محدودة بالحد الكلي مش بحد كل جهاز.
 *  ٤) الرجوع للأصلي: نفس الرمز + الكود على الأصلي بيلغي الشاهد وبيستهلك
 *     الرمز — صاحب المحل ما يتقفلش بره لو النقلة ما تمتش.
 *
 * الحد الصادق بلا خادم/مفتاح بائع: الرمز موقّع ذاتيًا بمفتاح جهاز، فحامل
 * الكود نفسه يقدر يزوّر رمزًا من جهاز آخر — عشان كده الرمز ما بيديش أي
 * حق فوق مسار التبنّي الموجود (نفس الحد، وبيتحسب نقلة على الجديد)،
 * وقيمته في تعطيل الأصلي الصادق وسلسلة العدّاد ومنع إعادة الاستعمال.
 * إبطال ترخيص على جهاز لم يصدر رمزًا، أو منع استعمال رمز على جهاز ثالث
 * لم يرَ سجل المستعمل، مستحيل بلا خادم أو إعادة إصدار من البائع.
 */
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { sealDeviceState, verifyDeviceSeal } from './deviceSeal';
import { keystoreSign, keystorePublicKey, appSignatureFingerprint } from './keystoreBridge';
import { transferCodeKey, licenseTransfersUsed, recordLicenseTransfer, mergeTransferLedgerCounts, MAX_LICENSE_TRANSFERS } from './mobileLicense';
import { monotonicNowMs } from './trialAnchor';
import { sha256Hex } from './dataIntegrity';

export const TRANSFER_TOKEN_PREFIX = 'AGRIT1';
export const TRANSFER_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const USED_TOKENS_KEY = 'agri-license-transfer-used';
export const USED_TOKENS_FILE = 'agri-plus-license-transfer-used.json';
export const TRANSFERRED_OUT_KEY = 'agri-license-transferred-out';
export const TRANSFERRED_OUT_FILE = 'agri-plus-license-transferred-out.json';

export interface TransferTokenPayload {
  v: 1;
  codeKey: string;
  fromMachineId: string;
  transferCount: number;
  tokenId: string;
  issuedAt: number;
  expiresAt: number;
  /** بصمة شهادة توقيع التطبيق وقت الإصدار (ربط بالنسخة الموقعة) */
  cert: string;
}

export const licenseTransferIo = {
  getItem: (key: string): string | null => {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  setItem: (key: string, value: string): void => {
    try { localStorage.setItem(key, value); } catch { /* ignore */ }
  },
  readFile: async (name: string): Promise<string | null> => {
    const res = await Filesystem.readFile({ path: name, directory: Directory.Documents, encoding: Encoding.UTF8 });
    return typeof res.data === 'string' ? res.data : null;
  },
  writeFile: async (name: string, data: string): Promise<void> => {
    await Filesystem.writeFile({ path: name, data, directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true });
  }
};

function b64urlEncode(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(text: string): Uint8Array {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/').padEnd(text.length + (4 - (text.length % 4)) % 4, '=');
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

export function transferTokenCanonical(p: TransferTokenPayload): string {
  return ['agri-transfer:v1', p.codeKey, p.fromMachineId, String(p.transferCount),
    p.tokenId, String(p.issuedAt), String(p.expiresAt), p.cert].join(':');
}

function randomTokenId(): string {
  const arr = new Uint8Array(16);
  const c = (globalThis as any).crypto;
  if (c?.getRandomValues) c.getRandomValues(arr);
  else for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
  return Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
}

/* ── سجل الرموز المستعملة (مختوم + مرآة، دمج بالاتحاد) ─────────────────── */
async function readUsedTokenHashes(): Promise<Set<string>> {
  const out = new Set<string>();
  try {
    const local = JSON.parse(licenseTransferIo.getItem(USED_TOKENS_KEY) || '[]');
    if (Array.isArray(local)) for (const h of local) if (typeof h === 'string') out.add(h);
  } catch { /* مرآة تالفة */ }
  try {
    const raw = await licenseTransferIo.readFile(USED_TOKENS_FILE);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && Array.isArray(parsed.used)) {
      // ملف مختوم وختمه بايظ (تعديل/نسخ) ما بيتحسبش — المرآة هي المرجع
      const trusted = !parsed.sig || await verifyDeviceSeal('license-transfer-used', parsed.used, parsed.sig);
      if (trusted) for (const h of parsed.used) if (typeof h === 'string') out.add(h);
    }
  } catch { /* مفيش ملف */ }
  return out;
}

async function writeUsedTokenHashes(hashes: Set<string>): Promise<void> {
  const used = [...hashes].slice(-200);
  licenseTransferIo.setItem(USED_TOKENS_KEY, JSON.stringify(used));
  const sig = await sealDeviceState('license-transfer-used', used).catch(() => null);
  try {
    await licenseTransferIo.writeFile(USED_TOKENS_FILE, JSON.stringify(sig ? { v: 1, used, sig } : { v: 1, used }));
  } catch { /* المرآة كفاية للجلسة */ }
}

export async function isTransferTokenUsed(tokenId: string): Promise<boolean> {
  return (await readUsedTokenHashes()).has(sha256Hex('agri-transfer-token:' + tokenId));
}

/** دمج سجل مستعمل جاي من تصدير شامل — اتحاد بس، الاستيراد ما بيحييش رمزًا */
export async function mergeUsedTransferTokens(hashes: unknown): Promise<void> {
  if (!Array.isArray(hashes)) return;
  const current = await readUsedTokenHashes();
  for (const h of hashes) if (typeof h === 'string' && /^[0-9a-f]{64}$/.test(h)) current.add(h);
  await writeUsedTokenHashes(current);
}
export async function readUsedTransferTokenHashes(): Promise<string[]> {
  return [...await readUsedTokenHashes()];
}

/* ── شاهد التعطيل على الأصلي ────────────────────────────────────────────── */
export interface TransferredOutState {
  codeKey: string;
  tokenHash: string;
  transferCount: number;
  at: number;
  cleared?: boolean;
}

export async function readTransferredOut(): Promise<TransferredOutState | null> {
  const candidates: TransferredOutState[] = [];
  try {
    const local = JSON.parse(licenseTransferIo.getItem(TRANSFERRED_OUT_KEY) || 'null');
    if (local?.codeKey) candidates.push(local);
  } catch { /* ignore */ }
  try {
    const raw = await licenseTransferIo.readFile(TRANSFERRED_OUT_FILE);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed?.state?.codeKey) {
      const trusted = !parsed.sig || await verifyDeviceSeal('license-transferred-out', parsed.state, parsed.sig);
      if (trusted) candidates.push(parsed.state);
    }
  } catch { /* مفيش ملف */ }
  if (!candidates.length) return null;
  // الأشد: شاهد قائم (مش ملغي) بأعلى عدّاد هو الحكم
  const active = candidates.filter(c => !c.cleared);
  const pool = active.length ? active : candidates;
  return pool.sort((a, b) => (b.transferCount || 0) - (a.transferCount || 0))[0];
}

async function writeTransferredOut(state: TransferredOutState): Promise<void> {
  licenseTransferIo.setItem(TRANSFERRED_OUT_KEY, JSON.stringify(state));
  const sig = await sealDeviceState('license-transferred-out', state).catch(() => null);
  try {
    await licenseTransferIo.writeFile(TRANSFERRED_OUT_FILE, JSON.stringify(sig ? { v: 1, state, sig } : { v: 1, state }));
  } catch { /* المرآة كفاية للجلسة */ }
}

/** هل الكود ده اتنقل من الجهاز ده ولسه معطّل عليه؟ */
export async function isTransferredOut(code: string): Promise<TransferredOutState | null> {
  const state = await readTransferredOut();
  if (!state || state.cleared) return null;
  return state.codeKey === transferCodeKey(code) ? state : null;
}

/** دمج شاهد جاي من تصدير — القائم الأعلى عدّادًا بس، ما بيتلغيش بالاستيراد */
export async function mergeTransferredOut(incoming: unknown): Promise<void> {
  const inc = incoming as TransferredOutState | null;
  if (!inc || typeof inc !== 'object' || !inc.codeKey || inc.cleared) return;
  const current = await readTransferredOut();
  if (!current || current.cleared || Number(inc.transferCount) >= Number(current.transferCount)) {
    await writeTransferredOut({
      codeKey: String(inc.codeKey), tokenHash: String(inc.tokenHash || ''),
      transferCount: Number(inc.transferCount) || 0, at: Number(inc.at) || 0
    });
  }
}

/* ── إصدار / تحقق / استعمال ─────────────────────────────────────────────── */
export interface IssueTransferResult { ok: boolean; message: string; token?: string; payload?: TransferTokenPayload }

export async function issueLicenseTransferToken(opts: {
  code: string;
  fromMachineId: string;
  now?: number;
}): Promise<IssueTransferResult> {
  const code = String(opts.code || '').trim();
  if (!code) return { ok: false, message: 'البرنامج مش مفعَّل على الجهاز ده أصلاً — مفيش ترخيص يتنقل.' };
  const usedBefore = await licenseTransfersUsed(code);
  if (usedBefore >= MAX_LICENSE_TRANSFERS) {
    return { ok: false, message: `الترخيص ده اتنقل ${usedBefore} مرات — الحد الأقصى ${MAX_LICENSE_TRANSFERS} نقلات. كلّم البائع.` };
  }
  const publicKey = await keystorePublicKey().catch(() => '');
  if (!publicKey) {
    return { ok: false, message: 'مفتاح توقيع الجهاز (Keystore) مش متاح على الجهاز ده — رمز النقل الموقّع محتاجه. إلغاء التفعيل العادي لسه متاح.' };
  }
  const now = opts.now ?? monotonicNowMs();
  const payload: TransferTokenPayload = {
    v: 1,
    codeKey: transferCodeKey(code),
    fromMachineId: String(opts.fromMachineId || ''),
    transferCount: usedBefore + 1,
    tokenId: randomTokenId(),
    issuedAt: now,
    expiresAt: now + TRANSFER_TOKEN_TTL_MS,
    cert: await appSignatureFingerprint().catch(() => '')
  };
  const signatureB64 = await keystoreSign(transferTokenCanonical(payload)).catch(() => null);
  if (!signatureB64) return { ok: false, message: 'تعذّر توقيع رمز النقل بمفتاح الجهاز — ما اتعطّلش حاجة، جرّب تاني.' };
  // التعطيل قبل إظهار الرمز: عدّاد + شاهد مختوم، وبعدين الرمز يطلع
  const recorded = await recordLicenseTransfer(code);
  payload.transferCount = recorded;
  // العدّاد الفعلي ممكن يزيد عن المتوقع لو نقلة اتسجلت بالتوازي — إعادة توقيع
  const finalSig = recorded === usedBefore + 1
    ? signatureB64
    : await keystoreSign(transferTokenCanonical(payload)).catch(() => null);
  if (!finalSig) return { ok: false, message: 'تعذّر توقيع رمز النقل — النقلة اتسجلت في العدّاد، كلّم البائع لو الرمز ما طلعش.' };
  await writeTransferredOut({
    codeKey: payload.codeKey,
    tokenHash: sha256Hex('agri-transfer-token:' + payload.tokenId),
    transferCount: payload.transferCount,
    at: now
  });
  let sigBytes: Uint8Array;
  let pubBytes: Uint8Array;
  try {
    sigBytes = Uint8Array.from(atob(finalSig), ch => ch.charCodeAt(0));
    pubBytes = Uint8Array.from(atob(publicKey), ch => ch.charCodeAt(0));
  } catch {
    return { ok: false, message: 'توقيع الجهاز رجع بصيغة غير مفهومة — ما طلعش رمز.' };
  }
  const token = [TRANSFER_TOKEN_PREFIX,
    b64urlEncode(enc(JSON.stringify(payload))),
    b64urlEncode(sigBytes),
    b64urlEncode(pubBytes)].join('.');
  return {
    ok: true,
    token,
    payload,
    message: 'اتعطّل الترخيص على الجهاز ده وطلع رمز النقل. ادخل كود التفعيل والرمز ده على الجهاز الجديد خلال ٣٠ يوم. '
      + 'لو النقلة ما تمتش، نفس الرمز مع الكود هنا بيرجّع التفعيل. حد بلا خادم: الرمز ما بيبطلش نسخة على جهاز ما أصدرش رمزًا.'
  };
}

export function parseTransferToken(token: string): { payload: TransferTokenPayload; signature: Uint8Array; publicKey: Uint8Array } | null {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 4 || parts[0] !== TRANSFER_TOKEN_PREFIX) return null;
  try {
    const payload = JSON.parse(dec(b64urlDecode(parts[1])));
    if (payload?.v !== 1 || typeof payload.codeKey !== 'string' || typeof payload.tokenId !== 'string'
      || !Number.isInteger(payload.transferCount) || payload.transferCount < 1
      || !Number.isFinite(payload.issuedAt) || !Number.isFinite(payload.expiresAt)) return null;
    return { payload, signature: b64urlDecode(parts[2]), publicKey: b64urlDecode(parts[3]) };
  } catch { return null; }
}

/** توقيع Java ECDSA بييجي DER — WebCrypto عايز r||s الخام */
export function derToRawEcdsa(der: Uint8Array, size = 32): Uint8Array | null {
  try {
    let i = 0;
    if (der[i++] !== 0x30) return null;
    let len = der[i++];
    if (len & 0x80) { const n = len & 0x7f; len = 0; for (let k = 0; k < n; k++) len = (len << 8) | der[i++]; }
    const readInt = (): Uint8Array => {
      if (der[i++] !== 0x02) throw new Error('int');
      const l = der[i++];
      const bytes = der.slice(i, i + l);
      i += l;
      return bytes;
    };
    const pad = (b: Uint8Array): Uint8Array => {
      const trimmed = b[0] === 0 ? b.slice(1) : b;
      if (trimmed.length > size) throw new Error('big');
      const out = new Uint8Array(size);
      out.set(trimmed, size - trimmed.length);
      return out;
    };
    const r = pad(readInt());
    const s = pad(readInt());
    const raw = new Uint8Array(size * 2);
    raw.set(r, 0); raw.set(s, size);
    return raw;
  } catch { return null; }
}

export async function verifyTransferTokenSignature(parsed: NonNullable<ReturnType<typeof parseTransferToken>>): Promise<boolean> {
  const subtle = (globalThis as any).crypto?.subtle;
  if (!subtle) return false;
  const raw = derToRawEcdsa(parsed.signature);
  if (!raw) return false;
  try {
    const key = await subtle.importKey('spki', parsed.publicKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, raw, enc(transferTokenCanonical(parsed.payload)));
  } catch { return false; }
}

export interface RedeemTransferResult {
  ok: boolean;
  message: string;
  payload?: TransferTokenPayload;
  /** الرمز اتستعمل على الأصلي نفسه — الشاهد اتلغى والتفعيل يرجع */
  returnedToOriginal?: boolean;
}

/**
 * استعمال الرمز: فحص كامل ثم استهلاك (مرة واحدة على الجهاز ده).
 * التفعيل نفسه بيتم بمسار verifyMobileLicenseCode بعدها — الرمز بوابة
 * نقل، مش بديل كود التفعيل.
 */
export async function redeemLicenseTransferToken(opts: {
  token: string;
  code: string;
  now?: number;
}): Promise<RedeemTransferResult> {
  const parsed = parseTransferToken(opts.token);
  if (!parsed) return { ok: false, message: 'صيغة رمز النقل غير صحيحة.' };
  const { payload } = parsed;
  if (payload.codeKey !== transferCodeKey(String(opts.code || '').trim())) {
    return { ok: false, message: 'رمز النقل ده مش لكود التفعيل المدخل.' };
  }
  const now = opts.now ?? monotonicNowMs();
  if (payload.expiresAt < now) return { ok: false, message: 'رمز النقل انتهت صلاحيته (٣٠ يوم) — اصدر رمزًا جديدًا من الجهاز الأصلي أو كلّم البائع.' };
  if (payload.issuedAt > now + 2 * 24 * 60 * 60 * 1000) {
    return { ok: false, message: 'تاريخ إصدار رمز النقل في المستقبل — راجع تاريخ وساعة الجهاز.' };
  }
  if (payload.transferCount > MAX_LICENSE_TRANSFERS) {
    return { ok: false, message: `عدّاد النقلات في الرمز (${payload.transferCount}) فوق الحد الأقصى ${MAX_LICENSE_TRANSFERS} — مرفوض.` };
  }
  if (!await verifyTransferTokenSignature(parsed)) {
    return { ok: false, message: 'توقيع رمز النقل غير صالح — رمز معدَّل أو تالف.' };
  }
  if (await isTransferTokenUsed(payload.tokenId)) {
    return { ok: false, message: 'رمز النقل ده اتستعمل قبل كده على الجهاز ده — كل رمز مرة واحدة. اصدر رمزًا جديدًا من الأصلي.' };
  }
  // استهلاك قبل أي تفعيل: إعادة التشغيل في النص ما تحييش الرمز
  const used = await readUsedTokenHashes();
  used.add(sha256Hex('agri-transfer-token:' + payload.tokenId));
  await writeUsedTokenHashes(used);
  // عدّاد الجهاز الجديد بيكمل سلسلة الرمز — الحد كلي على السلسلة الصادقة.
  // بنرفعه لـ(عدّاد الرمز − ١): تبنّي التفعيل اللي بعده بيسجل النقلة نفسها
  // (+١) فيوصل لعدّاد الرمز بالظبط، بلا عدّ مزدوج لنفس النقلة.
  await mergeTransferLedgerCounts({ [payload.codeKey]: Math.max(0, payload.transferCount - 1) });
  // رجوع للأصلي: الشاهد بيتلغي بنفس الرمز
  const out = await readTransferredOut();
  const returnedToOriginal = !!out && !out.cleared
    && out.tokenHash === sha256Hex('agri-transfer-token:' + payload.tokenId);
  if (returnedToOriginal) {
    await writeTransferredOut({ ...out, cleared: true, at: now });
  }
  return {
    ok: true,
    payload,
    returnedToOriginal,
    message: returnedToOriginal
      ? 'الرمز اتستعمل على الجهاز الأصلي نفسه — التعطيل اتلغى والتفعيل يرجع بالكود.'
      : `رمز النقل سليم (نقلة رقم ${payload.transferCount} من ${MAX_LICENSE_TRANSFERS}) واتستهلك على الجهاز ده. كمّل التفعيل بالكود.`
  };
}
