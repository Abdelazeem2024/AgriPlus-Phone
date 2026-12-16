/**
 * E42: سياسة محتوى صارمة على كل رد، والنافذة في sandbox.
 * واتساق السياسة مع فلتر الشعار بيتقاس كـ**مجموعتين**: كل مصدر بيقبله الفلتر
 * لازم يكون مسموحاً في img-src. (الفحص القديم كان بيدوّر على نص https?:// في
 * pdf.ts، فمابيمسكش فلتراً أوسع من السياسة.)
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const security = require('../../electron/security.cjs');
const here = path.dirname(fileURLToPath(import.meta.url));
const mainSrc = fs.readFileSync(path.join(here, '../../electron/main.cjs'), 'utf8');

const csp = security.cspHeader();
assert.ok(csp.includes("default-src 'self'"), 'default-src self');
assert.ok(csp.includes("script-src 'self'"), 'السكربتات من البرنامج فقط');
assert.ok(!csp.includes('unsafe-eval'), 'مفيش unsafe-eval');
assert.ok(!/script-src[^;]*unsafe-inline/.test(csp), 'مفيش unsafe-inline للسكربتات');
assert.ok(csp.includes("object-src 'none'"), 'object-src ممنوع');
assert.ok(csp.includes("frame-ancestors 'none'"), 'مافيش تأطير');

// ── اتساق المجموعتين: مصادر الشعار ⊆ img-src ──
// قائمة الفلتر من الواجهة (تصريح مستقل)، والسياسة من security.cjs —
// المقارنة بين تصريحين منفصلين، مش قراءة نفس المتغير من الطرفين
const { LOGO_ACCEPTED_SCHEMES: rendererSchemes, logoSourceRegex } = await import('../../src/lib/imageSources');
const filterSchemes: string[] = [...rendererSchemes];

// الـregex اللي الفلتر بيستخدمه فعلاً: لازم يقبل عيّنة لكل مصدر معلَن،
// ويرفض مصدراً غير معلَن (فحص التصريحين وحده ما بيمسكش تعديل الـregex)
const re = logoSourceRegex();
const samples: Record<string, string> = {
  data: 'data:image/png;base64,iVBORw0KGgo=',
  https: 'https://example.com/logo.png',
  http: 'http://example.com/logo.png',
  file: 'file:///etc/passwd'
};
for (const scheme of filterSchemes) {
  assert.ok(samples[scheme], 'فيه عيّنة للمصدر ' + scheme);
  assert.ok(re.test(samples[scheme]), `الفلتر لازم يقبل ${scheme} (العيّنة: ${samples[scheme]})`);
}
// مصدر الـregex نفسه لازم يطابق النمط المبني من التصريح — أي انحراف (ws:// مثلاً)
// أو توسيع لفرع data (data:text/html) بيغيّر المصدر ويطلع أحمر
const expectedSource = '^(' + filterSchemes.map((sch: string) =>
  sch === 'data' ? 'data:image\\/(png|jpe?g|gif|webp|svg\\+xml);base64,' : sch + ':\\/\\/'
).join('|') + ')';
assert.strictEqual(re.source, expectedSource,
  'مصدر regex الفلتر لازم يطابق التصريح بالحرف. المتوقع: ' + expectedSource + ' — الموجود: ' + re.source);

// ── الطرف المستهلك: pdf.ts لازم يستخدم نفس التنفيذ، مفيش فلتر تاني ──
// (المراجعة كسرت الحارس ده بنسخة خاصة في pdf.ts: ^(data:|https?:|file:) — وكان بيعدّي)
const { sanitizeLogoSource } = await import('../../src/lib/imageSources');
for (const scheme of filterSchemes) {
  assert.strictEqual(sanitizeLogoSource(samples[scheme]), samples[scheme].trim(),
    `sanitizeLogoSource لازم يقبل ${scheme}`);
}
for (const bad of ['file:///etc/passwd', 'http://example.com/logo.png', 'blob:https://example.com/u',
                   'javascript:alert(1)', 'data:text/html;base64,AAA', '   ', '']) {
  assert.strictEqual(sanitizeLogoSource(bad), '', `sanitizeLogoSource لازم يرفض: ${bad}`);
}
const pdfSrcRaw = fs.readFileSync(path.join(here, '../../src/lib/pdf.ts'), 'utf8');
// نشيل التعليقات قبل الفحص: تعليق فيه مثال "data:image/png;..." مش فلتر
const pdfSrc = pdfSrcRaw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
assert.ok(/import\s*\{[^}]*\bsanitizeLogoSource\b[^}]*\}\s*from\s*'\.\/imageSources'/.test(pdfSrcRaw),
  'pdf.ts لازم يستورد sanitizeLogoSource من imageSources ويستخدمه');
assert.ok(!/new RegExp\([^)]*(data|https|file|ftp|blob)/i.test(pdfSrc),
  'pdf.ts ممنوع يبني regex مصادر خاص بيه — يستخدم sanitizeLogoSource');
assert.ok(!/\/[^\n\/]*(data:|https\?:|file:|ftp:|blob:)[^\n\/]*\//i.test(pdfSrc),
  'pdf.ts ممنوع يكون فيه regex مصادر خاص بيه (E42)');

// كون ثابت من المصادر: الـregex لازم يقبل المعلَن بالظبط ويرفض كل الباقي
const UNIVERSE: Record<string, string> = {
  blob: 'blob:https://example.com/uuid',
  file: 'file:///etc/passwd',
  http: 'http://example.com/logo.png',
  https: 'https://example.com/logo.png',
  ftp: 'ftp://example.com/logo.png',
  javascript: 'javascript:alert(1)',
  data: 'data:image/png;base64,iVBORw0KGgo='
};
for (const [scheme, sample] of Object.entries(UNIVERSE)) {
  const declared = filterSchemes.includes(scheme);
  const accepted = re.test(sample);
  if (declared) assert.ok(accepted, `الفلتر لازم يقبل ${scheme} لأنه معلَن`);
  else assert.ok(!accepted, `الفلتر ممنوع يقبل ${scheme} لأنه مش معلَن`);
}
const imgSrc = (csp.split(';').map(d => d.trim()).find(d => d.startsWith('img-src')) || '');
assert.ok(imgSrc, 'فيه توجيه img-src');
const allowed = new Set(
  imgSrc.replace('img-src', '').trim().split(/\s+/)
    .map(s => (s.endsWith(':') ? s.slice(0, -1) : s.replace(/'/g, '')))
);
// مساواة تامة: img-src لازم يكون بالظبط {'self','blob'} + المصادر المعلَنة.
// (المجموعة الجزئية كانت بتسمح للسياسة تتوسع: إضافة * كانت بتعدّي)
const expectedAllowed = new Set(['self', 'blob', ...filterSchemes]);
assert.deepStrictEqual([...allowed].sort(), [...expectedAllowed].sort(),
  'img-src لازم يساوي بالظبط: ' + [...expectedAllowed].sort().join(', ') + ' — الموجود: ' + [...allowed].sort().join(', '));
assert.ok(filterSchemes.length > 0, 'قائمة مصادر الشعار مش فاضية');

// النافذة الرئيسية في sandbox، والسياسة مربوطة بكل رد
const mainWindowBlock = mainSrc.slice(mainSrc.indexOf('function createWindow'), mainSrc.indexOf("app.on('before-quit'"));
assert.ok(/sandbox:\s*true/.test(mainWindowBlock), 'النافذة الرئيسية sandbox: true');
assert.ok(!/sandbox:\s*false/.test(mainWindowBlock), 'مافيش sandbox: false في النافذة الرئيسية');
assert.ok(/onHeadersReceived[\s\S]{0,300}Content-Security-Policy/.test(mainSrc), 'السياسة بتتحط على كل رد');
assert.ok(mainSrc.includes('security.cspHeader()'), 'وبتستخدم الدالة المقيسة نفسها');
console.log('PASS E42: CSP صارمة، وimg-src مساواة تامة مع المصادر المعلَنة، والمستهلك (pdf.ts) بيستخدم نفس التنفيذ، والنافذة في sandbox');
