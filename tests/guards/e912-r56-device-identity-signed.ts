/**
 * E912 (AGP-187): ملف الهوية **والسجل** موقّعين بمفتاح الجهاز، والحقن بإيد مرفوض.
 *
 * التاريخ (الحارس ده اتغيّر مرتين، وده اللي بيقيسه دلوقتي):
 *   - r57: الملف والسجل نص عادي، والمقبول = أي ٣٢ hex في السجل ⇒ حقن الملفين
 *     بإيد بيتقبل، ومفيش أي إشارة للمستخدم.
 *   - محاولة أولى (r59): القبول مربوط بمفتاح هوية العتاد ⇒ كسرت E04/E74 (هوية
 *     العتاد بتتغيّر مع إعادة التثبيت ⇒ الترخيص يضيع).
 *   - محاولة تانية (v2): رجّعت قبول السجل غير الموقّع ⇒ رجّع الحقن، وبقى بيغسل
 *     الهوية (بيعيد توقيع الملف المحقون).
 *   - الحالي (v3): **السجل نفسه موقّع بمفتاح الجهاز** (المفتاح في Documents،
 *     فبيعيش بعد إعادة التثبيت). سجل مكتوب بإيد = غير موثوق = مالوش سجل، والملف
 *     المرفوض **ما بيتصلحش** (مفيش غسيل).
 *
 * المقيس:
 *   أ) ملف + سجل مكتوبين بإيد ⇒ مرفوض + إشارة نزاهة.   (r57: مقبول ⇒ أحمر)
 *   ب) إعادة تثبيت حقيقية (التطبيق كتب الملفين ووقّعهم، وهوية العتاد اتغيّرت) ⇒ مقبول.
 *   ج) ملف بقيمة غير صالحة ⇒ مرفوض + إشارة.
 *   د) الهوية المحقونة ما بتتعادش توقيعها: الملف بيفضل زي ما هو بعد الرفض،
 *      والإشارة بتفضل (مفيش غسيل).
 */
import assert from 'node:assert';
import { setupDom } from './lib/harness';

process.env.NODE_ENV = 'test';
setupDom({});
const W = () => (globalThis as any);
const mod: any = await import('../../src/lib/mobileDeviceId');

const ID_FILE = 'agri-plus-device-id.txt';
const HISTORY_FILE = 'agri-plus-device-history.json';
const SIGNAL_KEY = 'agri-identity-integrity';
const files = new Map<string, string>();
let deviceRaw = 'phone-hardware-one';
mod.mobileDeviceIo.getId = async () => ({ identifier: deviceRaw });
mod.mobileDeviceIo.readFile = async (o: any) => {
  const v = files.get(String(o.path));
  if (v == null) throw new Error('مش موجود');
  return { data: v };
};
mod.mobileDeviceIo.writeFile = async (o: any) => { files.set(String(o.path), String(o.data)); return {}; };

/** إشارة النزاهة كما بتوصل للمستخدم: حالة محفوظة في التطبيق، مش وجود دالة */
function userSignal(): { untrusted?: boolean; message?: string } | null {
  try {
    const raw = localStorage.getItem(SIGNAL_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return p && p.untrusted ? p : null;
  } catch { return null; }
}

async function derivedOf(raw: string): Promise<string> {
  const buf = await W().crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(buf)).map((b: number) => b.toString(16).padStart(2, '0')).join('').substring(0, 32).toUpperCase();
}

// ── أ) حقن ملف + سجل مكتوبين بإيد ⇒ مرفوض + إشارة ─────────────────────────
W().localStorage.clear();
files.clear();
deviceRaw = 'phone-hardware-three';
const INJECTED = 'D'.repeat(32);
files.set(ID_FILE, INJECTED);
files.set(HISTORY_FILE, JSON.stringify([INJECTED]));   // سجل قديم/مكتوب بإيد: غير موقّع
const a = await mod.getMobileDeviceId();
const derived3 = await derivedOf(deviceRaw);
assert.strictEqual(a, derived3, 'حقن ملف + سجل بإيد ⇒ الهوية المعتمدة هي هوية العتاد، طلع ' + a);
const sigA = userSignal();
assert.ok(sigA && sigA.untrusted === true, 'ومعاها إشارة نزاهة ظاهرة (r57 كان بيقبل الحقن من غير أي أثر)');

// ── ب) إعادة تثبيت حقيقية: التطبيق كتب الملفين، وهوية العتاد اتغيّرت ───────
W().localStorage.clear();
files.clear();
deviceRaw = 'phone-hardware-one';
const first = await mod.getMobileDeviceId();
assert.ok(files.get(ID_FILE), 'التطبيق كتب ملف الهوية');
assert.ok(files.get(HISTORY_FILE), 'وكتب السجل');
W().localStorage.clear();                             // بيانات التطبيق اتمسحت
deviceRaw = 'phone-hardware-two-after-reinstall';     // وهوية العتاد اتغيّرت
const second = await mod.getMobileDeviceId();
assert.strictEqual(second, first,
  'إعادة تثبيت حقيقية: الهوية المحفوظة لازم تفضل (السجل الموقّع هو اللي بيشهد لها)، طلع ' + second);
assert.strictEqual(userSignal(), null, 'ومفيش إشارة على حالة سليمة');

// ── ج) ملف بقيمة غير صالحة ⇒ مرفوض + إشارة ────────────────────────────────
W().localStorage.clear();
files.clear();
deviceRaw = 'phone-hardware-four';
files.set(ID_FILE, 'NOT-AN-ID');
const c = await mod.getMobileDeviceId();
const derived4 = await derivedOf(deviceRaw);
assert.strictEqual(c, derived4, 'قيمة غير صالحة ⇒ هوية العتاد');
assert.ok(userSignal()?.untrusted === true, 'ومعاها إشارة نزاهة ظاهرة');

// ── د) مفيش غسيل: الملف المحقون بيفضل زي ما هو بعد الرفض ──────────────────
W().localStorage.clear();
files.clear();
const INJECTED2 = 'E'.repeat(32);
files.set(ID_FILE, INJECTED2);
files.set(HISTORY_FILE, JSON.stringify([INJECTED2]));
const before = files.get(ID_FILE);
const d1 = await mod.getMobileDeviceId();
const after = files.get(ID_FILE);
assert.strictEqual(d1, derived4, 'الهوية المحقونة ما بتتبنّاش');
assert.strictEqual(after, before, 'والملف المحقون ما بيتصلحش (ما بيتعاد توقيعهوش بمفتاح الجهاز)');
assert.ok(userSignal()?.untrusted === true, 'والإشارة بتفضل ظاهرة');
// ومحاولة تانية بنفس الملفات: نفس النتيجة (مفيش تعلّم/غسيل عبر التشغيلات)
W().localStorage.clear();
const d2 = await mod.getMobileDeviceId();
assert.strictEqual(d2, derived4, 'ومحاولة تانية بتفضل مرفوضة');

console.log('PASS E912: السجل موقّع بمفتاح الجهاز ⇒ حقن ملف+سجل بإيد مرفوض بإشارة · وإعادة التثبيت الحقيقية الهوية بتفضل · والملف المرفوض ما بيتصلحش (مفيش غسيل)');
