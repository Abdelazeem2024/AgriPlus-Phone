/**
 * E902 (AGP-099): الرقم السري — ٦ خانات ومنع المتسلسل، وترقية التجزئة، وقفل
 * ما يتشالش بمسح مفتاح localStorage.
 * العيب على r52: `isValidPin('1234')` = true · تجزئة SHA-256 القديمة بتتقبل بلا
 * ترقية · قفل المحاولات (lockedBeforeWipe=true ⇒ lockedAfterWipe=false).
 */
import assert from 'node:assert';
import fs from 'node:fs';
import { setupDom } from './lib/harness';

setupDom({});
const lock: any = await import('../../src/lib/appLock');

// ── ١) قوة الرقم ─────────────────────────────────────────────────────
assert.strictEqual(lock.isValidPin('1234'), false, '٤ خانات مرفوضة (كانت مقبولة)');
assert.strictEqual(lock.isValidPin('12345'), false, '٥ خانات مرفوضة');
assert.strictEqual(lock.isValidPin('123456'), false, 'المتسلسل الصاعد مرفوض');
assert.strictEqual(lock.isValidPin('654321'), false, 'والمتسلسل النازل');
assert.strictEqual(lock.isValidPin('111111'), false, 'الرقم المكرر مرفوض');
assert.strictEqual(lock.isValidPin('121212'), false, 'النمط المكرر مرفوض');
assert.strictEqual(lock.isValidPin('123123'), false, 'نمط 123123 مرفوض');
assert.strictEqual(lock.isValidPin('abcd12'), false, 'الحروف مرفوضة');
assert.strictEqual(lock.isValidPin('192837'), true, 'رقم عادي ٦ خانات مقبول');
assert.strictEqual(lock.isValidPin('48291536'), true, 'ورقم ٨ خانات مقبول');
assert.ok(typeof lock.describePinProblem('123456') === 'string', 'فيه سبب مكتوب للرفض');

// ── ٢) ترقية التجزئة عند أول فتح ناجح ─────────────────────────────────
const { sha256Hex } = await import('../../src/lib/dataIntegrity');
const legacy = sha256Hex('agri-lock:482915');
assert.strictEqual(lock.needsPinHashUpgrade(legacy), true, 'تجزئة SHA-256 القديمة محتاجة ترقية');
const up = await lock.verifyPinWithUpgrade('482915', legacy);
assert.strictEqual(up.ok, true, 'الرقم القديم بيفتح');
assert.ok(/^pbkdf2\$/.test(String(up.upgradedHash)), 'وبيرجّع تجزئة PBKDF2 جديدة — ' + String(up.upgradedHash).slice(0, 20));
assert.strictEqual(await lock.verifyPin('482915', up.upgradedHash), true, 'والتجزئة الجديدة بتفتح بنفس الرقم');
assert.strictEqual(await lock.verifyPin('482916', up.upgradedHash), false, 'والرقم الغلط مرفوض');
const modern = await lock.hashPin('482915');
assert.strictEqual(lock.needsPinHashUpgrade(modern), false, 'التجزئة الحديثة مش محتاجة ترقية');
assert.strictEqual((await lock.verifyPinWithUpgrade('482915', modern)).upgradedHash, undefined,
  'ومافيش ترقية تانية للتجزئة الحديثة');

// ── ٣) القفل بيفضل بعد مسح مفتاح localStorage ────────────────────────
const vault = new Map<string, any>();
lock.lockDurableIo.read = async () => vault.get('state') || null;
lock.lockDurableIo.write = async (s: any) => { vault.set('state', { ...s }); };

const ATTEMPTS_KEY = 'agri-lock-attempts';
(globalThis as any).localStorage.removeItem(ATTEMPTS_KEY);
vault.clear();

for (let i = 0; i < lock.MAX_PIN_ATTEMPTS; i++) await lock.recordFailedAttemptAsync();
assert.strictEqual(await lock.isLockedOutAsync(), true,
  `بعد ${lock.MAX_PIN_ATTEMPTS} محاولات: مقفول`);
assert.ok(vault.get('state')?.fails >= lock.MAX_PIN_ATTEMPTS, 'المرآة الدائمة فيها عدد المحاولات');

// العبث: مسح مفتاح المحاولات (اللي كان بيفتح القفل قبل كده)
(globalThis as any).localStorage.removeItem(ATTEMPTS_KEY);
assert.strictEqual(await lock.isLockedOutAsync(), true,
  'القفل بيفضل شغال بعد مسح مفتاح agri-lock-attempts (كان بيتشال)');

// وأشد: مسح كل التخزين المحلي
(globalThis as any).localStorage.clear();
assert.strictEqual(await lock.isLockedOutAsync(), true,
  'وحتى بعد localStorage.clear() القفل بيفضل من المرآة الدائمة');

// والتصفير بعد فتح ناجح بيمسح المرآة كمان
await lock.resetFailedAttemptsAsync();
assert.strictEqual(await lock.isLockedOutAsync(), false, 'التصفير بعد فتح ناجح بيفتح تاني');

// والواجهة بتستخدم النسخ غير المتزامنة
const gateSrc = fs.readFileSync(new URL('../../src/components/BiometricGate.tsx', import.meta.url), 'utf8');
assert.ok(/isLockedOutAsync/.test(gateSrc), 'البوابة بتقرا القفل من المرآة (isLockedOutAsync)');
assert.ok(/recordFailedAttemptAsync/.test(gateSrc), 'وبتسجّل المحاولة في المرآة (recordFailedAttemptAsync)');
assert.ok(/verifyPinWithUpgrade/.test(gateSrc), 'وبترقّي التجزئة عند أول فتح ناجح');

console.log('PASS E902: الرقم ٦ خانات بلا متسلسل/مكرر، والتجزئة القديمة بتترقّى أول فتح، والقفل بيفضل بعد مسح مفتاح المحاولات');
