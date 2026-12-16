#!/usr/bin/env node
/**
 * مولد بيان تحديث الهاتف الموقّع (latest.json)
 * =============================================
 * الهاتف بيقرا بيان واحد من عنوان ثابت، والبيان لازم يكون موقّع Ed25519 بالمفتاح
 * الخاص بتاع المالك، ومطابق للحمولة القانونية اللي التطبيق بيحسبها بنفسه:
 *
 *   product \n platform \n version \n versionCode \n publishedAt \n expiresAt \n url \n size \n sha256
 *
 * الاستخدام:
 *   node tools/make-android-update-manifest.mjs \
 *     --apk android/app/build/outputs/apk/release/app-release.apk \
 *     --version 1.7.7 \
 *     --url https://updates.agri-plus.app/android/agri-plus-1.7.7.apk \
 *     --key-file %LOCALAPPDATA%/AgriPlus/update-key.txt \
 *     --out latest.json [--expires-days 90] [--published-at 2026-12-14T10:00:00Z]
 *
 * المفتاح الخاص: ٦٤ حرف hex (٣٢ بايت) في أول سطر من الملف. المفتاح العام اللي
 * بيتحط في التطبيق = نفس المفتاح بصيغة hex.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as ed from '@noble/ed25519';

const PRODUCT = 'agri-plus';
const PLATFORM = 'android';

function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  if (i === -1) return fallback;
  const v = process.argv[i + 1];
  if (!v || v.startsWith('--')) throw new Error('--' + name + ' محتاج قيمة');
  return v;
}

function versionCodeOf(version) {
  const p = String(version).split('.').map(Number);
  if (p.length !== 3 || p.some(n => !Number.isInteger(n) || n < 0)) {
    throw new Error('الإصدار لازم يكون major.minor.patch بالأرقام: ' + version);
  }
  return p[0] * 1000000 + p[1] * 10000 + p[2] * 10;
}

const apkPath = arg('apk');
const version = arg('version');
const url = arg('url');
const keyFile = arg('key-file');
const out = arg('out', 'latest.json');
const expiresDays = Number(arg('expires-days', '90'));
const publishedAt = arg('published-at', new Date().toISOString().replace(/\.\d+Z$/, 'Z'));

if (!apkPath || !version || !url || !keyFile) {
  console.error('ناقص: --apk و--version و--url و--key-file مطلوبين');
  process.exit(2);
}
{
  // نفس صرامة العميل (U-012/U-081): رابط نظيف بلا credentials/query/fragment
  let u;
  try { u = new URL(url); } catch { console.error('الرابط مش URL صالح'); process.exit(2); }
  if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash || !u.pathname.endsWith('.apk')) {
    console.error('الرابط لازم https لملف .apk بلا credentials/query/fragment (التطبيق بيرفض غير كده)');
    process.exit(2);
  }
  if (!Number.isInteger(expiresDays) || expiresDays < 1 || expiresDays > 400) {
    console.error('--expires-days لازم عدد صحيح 1..400 (سقف صلاحية البيان في العميل)');
    process.exit(2);
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(publishedAt) || !Number.isFinite(Date.parse(publishedAt))) {
    console.error('--published-at لازم ISO UTC بصيغة ...Z');
    process.exit(2);
  }
}

const apk = fs.readFileSync(apkPath);
if (apk.length < 1024 || apk.length > 200 * 1024 * 1024) {
  console.error('حجم APK برّه حدود العميل (1KB..200MB): ' + apk.length);
  process.exit(2);
}
const sha256 = crypto.createHash('sha256').update(apk).digest('hex');
const size = apk.length;
const versionCode = versionCodeOf(version);

const rawKey = fs.readFileSync(keyFile, 'utf8').trim().split(/\r?\n/)[0].trim();
if (!/^[0-9a-fA-F]{64}$/.test(rawKey)) {
  console.error('المفتاح الخاص لازم يكون ٦٤ حرف hex — اللي في الملف: ' + rawKey.length + ' حرف');
  process.exit(2);
}
const privKey = Buffer.from(rawKey, 'hex');
const pubKeyHex = Buffer.from(await ed.getPublicKeyAsync(privKey)).toString('hex');

const expiresAt = new Date(Date.parse(publishedAt) + expiresDays * 24 * 60 * 60 * 1000)
  .toISOString().replace(/\.\d+Z$/, 'Z');

const payload = [PRODUCT, PLATFORM, version, String(versionCode), publishedAt, expiresAt, url, String(size), sha256].join('\n');
const signature = Buffer.from(await ed.signAsync(Buffer.from(payload, 'utf8'), privKey)).toString('base64');

const manifest = {
  product: PRODUCT, platform: PLATFORM, version, versionCode,
  publishedAt, expiresAt, url, size, sha256, signature
};
fs.writeFileSync(out, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

console.log('اتكتب: ' + path.resolve(out));
console.log('المفتاح العام (اللي لازم يكون في التطبيق public/update-pubkey.txt): ' + pubKeyHex);
console.log('versionCode: ' + versionCode + ' · size: ' + size + ' · sha256: ' + sha256);
console.log('الرابط: ' + url);
console.log('صلاحية البيان لحد: ' + expiresAt);
console.log('تنبيه نشر: البيان والـAPK عامان بالتصميم على GitHub Pages — مفيش فيهم بيانات محل، والمفتاح الخاص مايطلعش من جهاز المالك أبدًا (لا Secrets ولا المستودع). جدّد البيان قبل انتهائه وإلا القناة تقف بأمان.');
