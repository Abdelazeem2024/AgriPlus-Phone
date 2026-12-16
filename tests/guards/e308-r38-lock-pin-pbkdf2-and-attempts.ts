/**
 * E308 (R38b / E-02): الرقم السري البديل — تجزئة قوية + حد محاولات فعلي.
 * العيب على r38: SHA-256 لمرة واحدة بملح ثابت، ومفيش عدّاد محاولات.
 */
import assert from 'node:assert';
import { setupDom } from './lib/harness';

setupDom({});
const lock = await import('../../src/lib/appLock');

const h1 = await lock.hashPin('1234');
const h2 = await lock.hashPin('1234');
assert.ok(/^pbkdf2\$\d+\$[0-9a-f]{32}\$[0-9a-f]{64}$/.test(h1), `صيغة التجزئة PBKDF2 — ${String(h1).slice(0, 40)}`);
const parts = h1.split('$');
assert.ok(Number(parts[1]) >= 100000, `عدد الدورات ≥ ١٠٠٠٠٠ — ${parts[1]}`);
assert.notStrictEqual(h1, h2, 'نفس الرقم بملح مختلف = تجزئة مختلفة');

assert.strictEqual(await lock.verifyPin('1234', h1), true, 'الرقم الصح بيفتح');
assert.strictEqual(await lock.verifyPin('1235', h1), false, 'الغلط مرفوض');
assert.strictEqual(await lock.verifyPin('', h1), false, 'الفاضي مرفوض');

const { sha256Hex } = await import('../../src/lib/dataIntegrity');
const legacy = sha256Hex('agri-lock:4321');
assert.strictEqual(await lock.verifyPin('4321', legacy), true, 'الرقم القديم (SHA-256) لسه شغال');

lock.resetFailedAttempts();
assert.strictEqual(lock.isLockedOut(), false, 'قبل أي محاولة: مش مقفول');
for (let i = 1; i < lock.MAX_PIN_ATTEMPTS; i++) {
  lock.recordFailedAttempt();
  assert.strictEqual(lock.isLockedOut(), false, `بعد ${i} محاولة: لسه مش مقفول`);
}
lock.recordFailedAttempt();
assert.strictEqual(lock.isLockedOut(), true, `بعد ${lock.MAX_PIN_ATTEMPTS} محاولات: مقفول`);
assert.ok(lock.lockoutRemainingMs() > 50000, `مدة القفل دقيقة على الأقل — ${lock.lockoutRemainingMs()}ms`);
// U-049: مدة القفل بساعة رتيبة داخل الجلسة — تقديم ساعة الجهاز ٦١ ثانية
// ما بيفتحش القفل (كان بيتلغي بتقديم الساعة). الفتح بمرور المدة الحقيقية
// أو بالتصفير بعد نجاح، مش بتحريك ساعة الحائط.
assert.strictEqual(lock.isLockedOut(Date.now() + 61 * 1000), true, 'تقديم ساعة الجهاز ما بيفتحش القفل (رتيبة)');
assert.ok(lock.lockoutRemainingMs(Date.now() + 61 * 1000) > 0, 'والمتبقي الرتيب لسه موجب رغم تقديم الساعة');
lock.resetFailedAttempts();
assert.strictEqual(lock.isLockedOut(), false, 'والتصفير بعد نجاح بيفتح تاني');

console.log(`PASS E308: الرقم السري بـPBKDF2 (${parts[1]} دورة، ملح عشوائي) وحد ${lock.MAX_PIN_ATTEMPTS} محاولات بقفل مؤقت`);
