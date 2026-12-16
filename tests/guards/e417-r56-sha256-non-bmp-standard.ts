/**
 * E417 (r56 / AGP-229 · P-078): بصمة SHA-256 اليدوية كانت **غير قياسية** لأي
 * حرف خارج BMP (إيموجي). الترميز كان `charCodeAt` + ٣ بايت، فالزوج surrogate
 * بيتكتب ٣+٣ (CESU-8) بدل ٤ بايت UTF-8 ⇒ الرقم مش SHA-256 القياسي.
 *
 * ليه ده مهم: البصمة هي اللي بتقول «البيانات دي زي ما البرنامج كتبها». لو حد
 * من برّه (سكربت تدقيق، أداة نسخ، دعم فني) حسب SHA-256 القياسي على نفس الملف
 * هيطلع رقم مختلف ويقول «اتعدّل» وهو سليم — والعكس: أي مقارنة بين المسارين
 * (محلي/هاتف) على اسم فيه إيموجي بتفشل.
 *
 * الحارس بيقيس: (١) البصمة = SHA-256 القياسي بالبايت (Node crypto) لنصوص فيها
 * إيموجي، (٢) بصمة قديمة مخزَّنة (CESU-8) بتتقبل «سليمة» مش «معدَّلة»،
 * (٣) والملف المعدَّل فعلاً لسه بيتكشف، (٤) ورقم سري قديم فيه إيموجي لسه بيفتح.
 * المقاس على r51: البصمة بتطلع مختلفة عن القياسي ⇒ أحمر.
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import { sha256Hex, withIntegrity, verifyIntegrity, computeIntegrityHash } from '../../src/lib/dataIntegrity';
import { verifyPin } from '../../src/lib/appLock';

const standard = (s: string) => crypto.createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex');
/** ترميز CESU-8 (الغلط القديم) — مكتوب هنا في الحارس عشان مايعتمدش على دالة جديدة في الكود */
const cesu8 = (s: string) => {
  const b: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) b.push(c);
    else if (c < 0x800) b.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else b.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Buffer.from(b);
};
const legacyHash = (s: string) => crypto.createHash('sha256').update(cesu8(s)).digest('hex');

// ── ١) نصوص فيها حروف خارج BMP: البصمة لازم تساوي SHA-256 القياسي ──
const samples = ['😀', 'سماد يوريا 🌱 ٥ كيلو', '👨‍👩‍👧‍👦 عيلة', 'a😀b𠜎c', 'محمد 🧪'];
for (const s of samples) {
  assert.strictEqual(sha256Hex(s), standard(s),
    `SHA-256 لأي نص لازم يطابق القياسي — «${s}»: طلع ${sha256Hex(s)} والمتوقع ${standard(s)}`);
}
// تحكّم: النص اللي كله داخل BMP ما بيتغيّرش
assert.strictEqual(sha256Hex('سماد يوريا'), standard('سماد يوريا'), 'النص العربي العادي زي ما هو');

// ── ٢) بصمة قديمة (CESU-8) على بيانات فيها إيموجي: بتتقبل «سليمة» ──
const data = { customers: [{ id: 'c1', name: 'أحمد 🌿' }], products: [], invoices: [] };
const legacySeal = legacyHash(JSON.stringify({ customers: data.customers, invoices: [], products: [] }));
const sealedLegacy = { ...data, integrityHash: legacySeal };
assert.strictEqual(verifyIntegrity(sealedLegacy), 'ok',
  'بيانات مختمة بالترميز القديم بتتقبل سليمة (مفيش «اتعدّلت من برّه» كاذبة)');

// ── ٣) التعديل الحقيقي لسه بيتكشف ──
const tampered = { ...sealedLegacy, customers: [{ id: 'c1', name: 'أحمد 🌿', phone: '0100' }] };
assert.strictEqual(verifyIntegrity(tampered), 'tampered', 'التعديل الحقيقي لسه بيتكشف');
const sealedNew = withIntegrity(data);
assert.strictEqual(verifyIntegrity(sealedNew), 'ok', 'والختم الجديد بيتحقق');
assert.strictEqual(computeIntegrityHash(data), sha256Hex(JSON.stringify({ customers: data.customers, invoices: [], products: [] })),
  'computeIntegrityHash بيمر على نفس الترميز القياسي');

// ── ٤) رقم سري قديم (SHA-256 خام) فيه إيموجي لسه بيفتح ──
const pin = '1234🔒';
const oldHash = legacyHash('agri-lock:' + pin);
assert.strictEqual(await verifyPin(pin, oldHash), true,
  'الرقم القديم اللي اتخزن بترميز CESU-8 لسه بيفتح — الإصلاح مايقفلش عميل بره');
assert.strictEqual(await verifyPin('1234🔓', oldHash), false, 'والرقم الغلط لسه مرفوض');

console.log('PASS e417: بصمة SHA-256 قياسية للحروف خارج BMP، والبصمات القديمة بتتقبل ومابتضيعش عميل');
