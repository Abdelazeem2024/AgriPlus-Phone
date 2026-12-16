/**
 * E160: مولّد بيان تحديث الهاتف — البيان اللي بيطلعه **بيقبله** بوابة التطبيق.
 *
 * قبل كده مكانش فيه أي سكربت في الشجرة بيولّد latest.json للهاتف (الأداة المحمولة
 * بتكتب المفتاح العام وبتوقّع بيان الكمبيوتر). يعني المسار: «ابنِ APK ⇒ وقّع بيان
 * ⇒ ارفعه» كان ناقص حلقة، والمالك كان هيقف عندها.
 *
 * القياس هنا: نولّد زوج مفاتيح، نوقّع بيان بالاسكربت الحقيقي، ونتحقق إن بوابة
 * التطبيق (`verifyUpdateManifest`) بتقبله — وكمان بترفضه لو الملف اتغيّر أو لو
 * الرابط من أصل تاني أو لو الإصدار مش أحدث.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { setupDom } from './lib/harness';

setupDom({});
const W = () => (globalThis as any);
const ed: any = await import('@noble/ed25519');
const au: any = await import('../../src/lib/appUpdate');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-'));
const priv = crypto.randomBytes(32);
const pubHex = Buffer.from(await ed.getPublicKeyAsync(priv)).toString('hex');
const keyFile = path.join(tmp, 'key.txt');
fs.writeFileSync(keyFile, priv.toString('hex') + '\n', 'utf8');

// ملف «APK» وهمي بحجم معقول
const apkPath = path.join(tmp, 'app-release.apk');
const apkBytes = crypto.randomBytes(512 * 1024);
fs.writeFileSync(apkPath, apkBytes);
const sha = crypto.createHash('sha256').update(apkBytes).digest('hex');

const outFile = path.join(tmp, 'latest.json');
const url = 'https://abdelazeem2024.github.io/Agri-plus-updates-/android/agri-plus-1.7.7.apk';
const stdout = execFileSync('node', [
  'tools/make-android-update-manifest.mjs',
  '--apk', apkPath, '--version', '1.7.7', '--url', url,
  '--key-file', keyFile, '--out', outFile, '--published-at', '2026-12-14T10:00:00Z'
], { cwd: process.cwd(), encoding: 'utf8' });

assert.ok(stdout.includes(pubHex), 'السكربت بيطبع المفتاح العام اللي لازم يتحط في التطبيق');
const manifest = JSON.parse(fs.readFileSync(outFile, 'utf8'));
assert.strictEqual(manifest.versionCode, 1070070, 'versionCode = 1×1e6 + 7×1e4 + 7×10 = 1070070، طلع ' + manifest.versionCode);
assert.strictEqual(manifest.size, apkBytes.length, 'الحجم من الملف نفسه');
assert.strictEqual(manifest.sha256, sha, 'البصمة من الملف نفسه');
assert.strictEqual(manifest.product, 'agri-plus', 'المنتج agri-plus');
assert.strictEqual(manifest.platform, 'android', 'المنصة android');
assert.ok(manifest.expiresAt > manifest.publishedAt, 'الصلاحية بعد النشر');

// ── بوابة التطبيق بتقبل البيان اللي السكربت طلعه ────────────────────────
const ctx = { currentVersionCode: 1070060, manifestUrl: 'https://abdelazeem2024.github.io/Agri-plus-updates-/android/latest.json', now: new Date('2026-12-15T00:00:00Z') };
const ok = await au.verifyUpdateManifest(manifest, pubHex, ctx);
assert.ok(ok.ok, 'البوابة قبلت البيان المولَّد: ' + JSON.stringify(ok));

// ── وبترفضه لو الملف اتغيّر (بصمة مختلفة) ──────────────────────────────
const tampered = { ...manifest, sha256: 'f'.repeat(64) };
const bad = await au.verifyUpdateManifest(tampered, pubHex, ctx);
assert.strictEqual(bad.ok, false, 'بصمة متغيّرة ⇒ مرفوض');
assert.ok(/توقيع/.test(String(bad.reason)), 'السبب: التوقيع، طلع ' + bad.reason);

// ── وبترفض رابط من أصل تاني (نفس الحمولة موقّعة) ───────────────────────
const payloadOf = (m: any) => [m.product, m.platform, m.version, String(m.versionCode), m.publishedAt, m.expiresAt, m.url, String(m.size), m.sha256].join('\n');
const otherUrl = { ...manifest, url: 'https://github.com/owner/repo/releases/download/v1.7.7/app.apk' };
otherUrl.signature = Buffer.from(await ed.signAsync(Buffer.from(payloadOf(otherUrl), 'utf8'), priv)).toString('base64');
const badUrl = await au.verifyUpdateManifest(otherUrl, pubHex, ctx);
assert.strictEqual(badUrl.ok, false, 'رابط من أصل مختلف ⇒ مرفوض');
assert.ok(/أصل مختلف/.test(String(badUrl.reason)), 'السبب: أصل مختلف، طلع ' + badUrl.reason);

// ── ولو الإصدار مش أحدث ────────────────────────────────────────────────
const same = await au.verifyUpdateManifest(manifest, pubHex, { ...ctx, currentVersionCode: 1070070 });
assert.strictEqual(same.ok, false, 'نفس الإصدار ⇒ مرفوض (مش تحديث)');

fs.rmSync(tmp, { recursive: true, force: true });
console.log('PASS E160: مولّد البيان طلع latest.json موقّع وبوابة التطبيق قبلته · وبصمة متغيّرة/رابط دومين تاني/إصدار غير أحدث كلهم مرفوضين');
