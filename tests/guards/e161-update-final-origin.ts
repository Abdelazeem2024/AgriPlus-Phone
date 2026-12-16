/**
 * E161: التنزيل اللي بينتهي على أصل مختلف (تحويلة) بيترفض.
 *
 * مع GitHub Pages الملفات بتتخدم من نفس الأصل، لكن `fetch` بيتبع التحويلات —
 * فلو الاستضافة حوّلت لـCDN أو دومين تاني، الملف اللي بيتنزّل مش من نفس أصل
 * البيان، وقاعدة «نفس الدومين» بتتكسر بصمت. الحارس ده بيقيس العنوان النهائي.
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import { setupDom } from './lib/harness';

setupDom({});
const W = () => (globalThis as any);
const au: any = await import('../../src/lib/appUpdate');

const MANIFEST_URL = au.UPDATE_MANIFEST_URL;
assert.ok(/^https:\/\/abdelazeem2024\.github\.io\/Agri-plus-updates-\/android\/latest\.json$/.test(MANIFEST_URL),
  'عنوان البيان = GitHub Pages للمستودع بمجلد android/، طلع: ' + MANIFEST_URL);

const bytes = crypto.randomBytes(2048);
const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
const sha = crypto.createHash('sha256').update(bytes).digest('hex');
const manifest = {
  version: '1.7.7', versionCode: 1070070,
  url: MANIFEST_URL.replace('latest.json', 'agri-plus-1.7.7.apk'),
  size: bytes.length, sha256: sha, publishedAt: '2026-12-14T10:00:00Z', expiresAt: '2027-03-14T10:00:00Z'
};

const realFetch = globalThis.fetch;
const realBtoa = W().btoa;
W().btoa = (s: string) => Buffer.from(s, 'binary').toString('base64');

async function tryDownload(finalUrl: string | null) {
  globalThis.fetch = (async () => ({
    ok: true, status: 200, url: finalUrl || undefined,
    arrayBuffer: async () => buf
  })) as any;
  return au.downloadAndVerify(manifest as any);
}

// ── ١) نفس الأصل ⇒ بيمشي لخطوة الحفظ ───────────────────────────────────
const sameOrigin = await tryDownload(manifest.url);
assert.ok(!/أصل مختلف/.test(String(sameOrigin.reason || '')), 'نفس الأصل ما اترفضش بسبب الأصل: ' + JSON.stringify(sameOrigin));

// ── ٢) تحويلة لدومين تاني ⇒ مرفوض ──────────────────────────────────────
const cross = await tryDownload('https://cdn.example.net/files/agri-plus-1.7.7.apk');
assert.strictEqual(cross.ok, false, 'تحويلة لدومين تاني ⇒ مرفوض');
assert.ok(/أصل مختلف/.test(String(cross.reason)), 'السبب بيقول أصل مختلف: ' + cross.reason);

// ── ٣) تحويلة داخل نفس الأصل (مجلد تاني) ⇒ مقبولة ──────────────────────
const sameHost = await tryDownload('https://abdelazeem2024.github.io/Agri-plus-updates-/files/agri-plus-1.7.7.apk');
assert.ok(!/أصل مختلف/.test(String(sameHost.reason || '')), 'نفس المضيف بمجلد مختلف مقبول: ' + JSON.stringify(sameHost));

// ── ٤) http على نفس المضيف ⇒ مرفوض (الأصل مختلف: بروتوكول تاني) ────────
const http = await tryDownload('http://abdelazeem2024.github.io/Agri-plus-updates-/android/a.apk');
assert.strictEqual(http.ok, false, 'http ⇒ مرفوض');

globalThis.fetch = realFetch;
W().btoa = realBtoa;
console.log('PASS E161: عنوان البيان GitHub Pages بمجلد android/ · نفس الأصل بيمشي · تحويلة لدومين تاني مرفوضة · نفس المضيف بمجلد تاني مقبول · http مرفوض');
