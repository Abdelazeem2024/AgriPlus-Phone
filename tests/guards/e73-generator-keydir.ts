/**
 * E73/B3: أداة التوليد هدفها الافتراضي الهاتف (PROD-002 بمفتاح الهاتف)،
 * وماتولّدش أي مفتاح بنفسها، ومفتاح غلط للهدف بيترفض قبل التوليد.
 * (مفتاح الهاتف الحقيقي مش في الأرشيف — الحارس ده بيستخدم زوجاً تجريبياً فقط)
 *
 * سجل الإصدارات: أداة التوليد بتسجّل كل كود بتصدره في license-generator/issued/.
 * الحارس ده بيوجّهها لمجلد مؤقت (AGRI_ISSUED_DIR) فما بيكتبش جوه شجرة المنتج
 * خالص — وده اللي بيخلّي «الأرشيف = المصدر» (اتأكد بـe165-tree-purity).
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const generator = path.join(here, '../../license-generator/generate.cjs');
const machine = 'DEADBEEFDEADBEEFDEADBEEFDEADBEEF';
// سجل الإصدارات بيتكتب في مجلد مؤقت — مش في شجرة المنتج
const issuedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-issued-'));
const genEnv = { ...process.env, AGRI_ISSUED_DIR: issuedDir };

// 1) بدون مجلد مفاتيح: بتفشل بوضوح ومابتخترعش مفتاحاً
const noKey = spawnSync(process.execPath, [generator, machine, 'PERM', '1', '--key-dir', path.join(os.tmpdir(), 'no-such-keys-dir')], { encoding: 'utf8', env: genEnv });
assert.strictEqual(noKey.status, 1, 'لازم تفشل لو المفتاح مش موجود');
assert.ok(noKey.stderr.includes('لا يوجد مفتاح خاص'), 'رسالة واضحة: ' + noKey.stderr.trim().slice(0, 80));

// 2) B3/M-054/M-055: منتج PROD-006 القديم بيترفض صراحة قبل أي توليد
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-keys-'));
const { privateKey } = crypto.generateKeyPairSync('ed25519');
fs.writeFileSync(path.join(dir, 'private-key.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }) as string, 'utf8');

const wrongProduct = spawnSync(process.execPath, [generator, machine, 'YEAR', '1', '--key-dir', dir, '--product', 'PROD-006'], { encoding: 'utf8', env: genEnv });
assert.strictEqual(wrongProduct.status, 1, 'PROD-006 مرفوض');
assert.ok(wrongProduct.stderr.includes('PROD-002'), 'والرسالة بتسمي المنتج الصح: ' + wrongProduct.stderr.trim().slice(0, 80));
assert.ok(!/AGRI2\./.test(wrongProduct.stdout), 'ومفيش كود طلع');

// 3) مفتاح تجريبي على هدف الهاتف الافتراضي: بيترفض ببصمتين قبل التوليد
//    (كان بيتحقق بمفتاح الحاسوب فيطلع كود هاتف مرفوض في البرنامج)
const wrongKey = spawnSync(process.execPath, [generator, machine, 'PERM', '1', '--key-dir', dir], { encoding: 'utf8', env: genEnv });
assert.strictEqual(wrongKey.status, 1, 'مفتاح مش بتاع الهاتف: رفض قبل التوليد');
assert.ok(wrongKey.stderr.includes('مش مفتاح الهاتف'), 'ورسالة واضحة: ' + wrongKey.stderr.trim().slice(0, 80));
assert.ok(!/AGRI2\./.test(wrongKey.stdout), 'ومفيش كود يتبعت للعميل بالغلط');
assert.ok(!wrongKey.stdout.includes('✔'), 'ومايطبعش علامة نجاح كاذبة');

// 4) نفس المفتاح التجريبي على هدف الحاسوب الصريح: بيترفض برضه
const wrongPc = spawnSync(process.execPath, [generator, machine, 'DAYS7', '--target', 'pc', '--key-dir', dir], { encoding: 'utf8', env: genEnv });
assert.strictEqual(wrongPc.status, 1, 'مفتاح مش بتاع الحاسوب: رفض');
assert.ok(wrongPc.stderr.includes('مش مفتاح الحاسوب'), 'ورسالة الهدف صح');

// 5) B3/M-058: DAYS بره المدى بيترفض برسالة مدة، مش «نوع غير معروف»
const badDays = spawnSync(process.execPath, [generator, machine, 'DAYS0', '--key-dir', dir], { encoding: 'utf8', env: genEnv });
assert.strictEqual(badDays.status, 1, 'DAYS0 مرفوض');
assert.ok(badDays.stderr.includes('3650'), 'ورسالة المدى واضحة');
console.log('PASS E73: أداة التوليد هاتف افتراضياً PROD-002، PROD-006 مرفوض، مفتاح غلط للهدف بيترفض قبل التوليد، وDAYS بمدى واضح');
