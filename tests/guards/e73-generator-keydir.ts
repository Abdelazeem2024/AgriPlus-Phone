/**
 * E73: أداة التوليد تقبل مجلد مفاتيح ومنتجاً صريحاً، وماتولّدش أي مفتاح بنفسها.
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

// 2) مجلد مفاتيح تجريبي + منتج صريح: بيولّد كوداً للمنتج المطلوب ويوقّعه بمفتاح المجلد
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-keys-'));
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
fs.writeFileSync(path.join(dir, 'private-key.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }) as string, 'utf8');

const run = spawnSync(process.execPath, [generator, machine, 'YEAR', '1', '--key-dir', dir, '--product', 'PROD-006'], { encoding: 'utf8', env: genEnv });
assert.strictEqual(run.status, 0, 'التوليد نجح: ' + run.stderr);
const code = (run.stdout.match(/AGRI2\.[A-Za-z0-9_\-.]+\.[A-Za-z0-9_\-]+/) || [])[0];
assert.ok(code, 'الكود ظهر في المخرجات: ' + run.stdout.slice(0, 120));

const [, payloadB64, sigB64] = code.split('.');
const payload = Buffer.from(payloadB64, 'base64url').toString('utf8');
assert.ok(payload.startsWith('PROD-006|'), 'الكود للمنتج المطلوب: ' + payload.slice(0, 20));
assert.ok(payload.includes(machine), 'ولنفس الجهاز');
const sigOk = crypto.verify(null, Buffer.from(payload, 'utf8'), publicKey, Buffer.from(sigB64, 'base64url'));
assert.strictEqual(sigOk, true, 'التوقيع بمفتاح المجلد الممرَّر');
// 3) مجلد مفتاح غلط مع منتج الحاسوب: التحقق الذاتي بيفشل (مش بيقول ✔)
const wrongKey = spawnSync(process.execPath, [generator, machine, 'PERM', '1', '--key-dir', dir], { encoding: 'utf8', env: genEnv });
assert.strictEqual(wrongKey.status, 1, 'مفتاح مش بتاع البرنامج: التحقق الذاتي يفشل');
assert.ok(wrongKey.stderr.includes('لم يجتز التحقق الذاتي'), 'ورسالة واضحة: ' + wrongKey.stderr.trim().slice(0, 60));
assert.ok(!wrongKey.stdout.includes('✔'), 'ومايطبعش علامة نجاح كاذبة');
console.log('PASS E73: أداة التوليد بتاخد مجلد مفاتيح ومنتجاً، ومابتخترعش مفتاحاً، وبتتحقق بمفتاح البرنامج');
