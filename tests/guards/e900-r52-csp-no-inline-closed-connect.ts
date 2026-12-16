/**
 * E900 (AGP-096): سياسة المحتوى — مفيش سكربت مضمَّن، والاتصالات على أصل معروف.
 * العيب على r52: index.html كان فيه سكربت مضمَّن (الوضع الليلي) و`script-src 'self'`
 * بلا nonce/hash ⇒ السكربت محظور فعلاً (inlineBlocked=true)، يعني الوضع الليلي
 * ما كانش بيتظبّط قبل الرسم أصلاً؛ و`connect-src 'self' https:` كان مفتوح لأي أصل.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

// ── ١) مفيش أي سكربت مضمَّن ────────────────────────────────────────────
const tags = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
assert.ok(tags.length > 0, 'index.html فيه سكربتات');
const srcs: string[] = [];
for (const t of tags) {
  const attrs = t[1] || '';
  const body = (t[2] || '').trim();
  const srcMatch = attrs.match(/\bsrc="([^"]+)"/);
  assert.ok(srcMatch, 'كل <script> لازم يكون له ملف src (مفيش كود مضمَّن): ' + attrs.slice(0, 90));
  assert.strictEqual(body, '', 'جوه وسم السكربت مايكونش كود — اتلقى: ' + body.slice(0, 70));
  srcs.push(srcMatch![1]);
}

// ── ٢) السياسة: script-src ملفات بس، وconnect-src قائمة مغلقة ─────────
const meta = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/);
assert.ok(meta, 'index.html فيه CSP');
const policy = meta![1];
const directive = (name: string) =>
  policy.split(';').map(d => d.trim()).find(d => d === name || d.startsWith(name + ' ')) || '';

const scriptSrc = directive('script-src');
assert.ok(scriptSrc, 'فيه توجيه script-src');
assert.strictEqual(scriptSrc, "script-src 'self'", 'script-src = self بس — الموجود: ' + scriptSrc);
assert.ok(!/unsafe-inline/.test(scriptSrc), 'مفيش unsafe-inline في script-src (الأنماط ليها توجيهها)');
assert.ok(!/unsafe-eval/.test(policy), 'مفيش unsafe-eval في السياسة كلها');

const connectSrc = directive('connect-src');
assert.ok(connectSrc, 'فيه توجيه connect-src');
const sources = connectSrc.replace('connect-src', '').trim().split(/\s+/).filter(Boolean);
assert.ok(!sources.includes('*'), 'connect-src مافيهوش *');
assert.ok(!sources.includes('https:'), 'connect-src مش مفتوح لكل https (كان كده)');
assert.ok(!sources.includes('http:'), 'ولا http');
for (const s of sources) {
  const ok = s === "'self'" || s === 'data:' || /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/i.test(s);
  assert.ok(ok, 'كل مصدر في connect-src لازم يكون أصل محدد: ' + s);
}
assert.ok(sources.some(s => /^https:\/\/abdelazeem2024\.github\.io$/.test(s)),
  'أصل التحديث (abdelazeem2024.github.io) لازم يكون مسموح — هو الدومين الوحيد اللي البرنامج بيتكلم معاه');

// ── ٣) الملفات المشار إليها موجودة فعلاً (يعني بتتحمّل) ───────────────
for (const src of srcs) {
  const clean = src.replace(/^\/+/, '');
  const candidates = [path.join(root, clean), path.join(root, 'public', clean)];
  assert.ok(candidates.some(p => fs.existsSync(p)), 'ملف السكربت موجود في الشجرة: ' + src);
}

// ── ٤) الملف الخارجي بيعمل اللي السكربت المضمَّن كان بيعمله ─────────────
const darkPath = path.join(root, 'public', 'dark-mode-init.js');
assert.ok(fs.existsSync(darkPath), 'public/dark-mode-init.js موجود');
const dark = fs.readFileSync(darkPath, 'utf8');
assert.ok(/localStorage\.getItem\('darkMode'\)/.test(dark), 'بيقيس تفضيل الوضع الليلي من التخزين');
assert.ok(/classList\.add\('dark'\)/.test(dark), 'وبيحط الكلاس على <html> قبل الرسم');
assert.ok(!/<script/i.test(dark), 'ملف JS خالص، مش HTML');

console.log('PASS E900: مفيش سكربت مضمَّن في index.html (والوضع الليلي بقى ملف بيتحمّل)، وconnect-src قائمة مغلقة فيها أصل التحديث بس');
