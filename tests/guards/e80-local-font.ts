/**
 * E52: خط الواجهة محلي — الشاشة ما تعتمدش على الإنترنت، والسياسة ضيقت
 * فمافيش مصدر خطوط خارجي. وكذلك الحزم والأدوات غير المستخدمة اتشالت.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const security = require('../../electron/security.cjs');

// 1) ملفات الخط موجودة محلياً
const fontsDir = path.join(root, 'public/fonts');
const fonts = fs.readdirSync(fontsDir).filter(f => f.endsWith('.woff2'));
assert.ok(fonts.length >= 1, 'خط عربي واحد على الأقل في public/fonts');
for (const f of fonts) {
  const size = fs.statSync(path.join(fontsDir, f)).size;
  assert.ok(size > 5000, `${f} ملف خط حقيقي (${size} بايت)`);
}

// 2) index.html بيستخدم الخط المحلي ومابيطلبش حاجة من الإنترنت
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
assert.ok(/@font-face/.test(html), 'فيه @font-face محلي');
assert.ok(/url\('\/fonts\/[^']+\.woff2'\)/.test(html), 'الخط من /fonts محلياً');
assert.ok(!/fonts\.googleapis\.com/.test(html), 'مافيش رابط Google Fonts');
assert.ok(!/fonts\.gstatic\.com/.test(html), 'مافيش رابط gstatic');

// 3) السياسة ضيقت: خطوط محلية فقط
const csp = security.cspHeader();
assert.ok(/font-src 'self' data:/.test(csp), 'font-src محلي: ' + csp);
assert.ok(!/fonts\.gstatic\.com/.test(csp), 'مافيش gstatic في السياسة');
assert.ok(!/fonts\.googleapis\.com/.test(csp), 'مافيش googleapis في السياسة');

// 4) الحزم والأدوات غير المستخدمة اتشالت من package.json
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
for (const dep of ['drizzle-orm', 'drizzle-kit', 'file-saver', 'date-fns', 'autoprefixer', 'postcss']) {
  assert.ok(!pkg.dependencies?.[dep] && !pkg.devDependencies?.[dep], `${dep} اتشالت (مش مستخدمة)`);
}
assert.ok(!pkg.scripts['db:generate'] && !pkg.scripts['db:push'], 'أوامر drizzle اتشالت');
assert.ok(!fs.existsSync(path.join(root, 'src/db/schema.ts')), 'ملف مخطط drizzle غير المستخدم اتشال');
assert.ok(!fs.existsSync(path.join(root, 'drizzle.config.ts')), 'إعداد drizzle اتشال');
console.log('PASS E52: الخط محلي والسياسة ضيقت والحزم غير المستخدمة اتشالت');
