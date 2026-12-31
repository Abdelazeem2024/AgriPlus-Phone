/** E1003: نقاط المالك 1.7.45 — جرس/إعلان/مخزون/تباين/مصروفات/ترخيص. */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { setupDom, renderApp, makeData } from './lib/harness';
import { localDay } from './lib/localDay';
import NotificationBell from '../../src/components/NotificationBell';
import Expenses from '../../src/pages/Expenses';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
let checks = 0;
const ok = (v: unknown, msg: string) => { checks++; assert.ok(v, msg); };
const eq = (a: unknown, b: unknown, msg: string) => { checks++; assert.strictEqual(a, b, msg); };

// الإصدار: مشتق من package.json ومتطابق في كل الأسطح، بلا رقم مثبّت
// يسقط مع كل رفع إصدار (جذر فشل CI 1.7.54).
const pkgVersion = JSON.parse(read('package.json')).version as string;
ok(/^\d+\.\d+\.\d+$/.test(pkgVersion), 'package version صالح');
ok(read('README.md').includes(pkgVersion), 'README نفس الإصدار');
ok(read('build/android/version.gradle').includes(`versionName "${pkgVersion}"`), 'gradle fallback نفس الإصدار');
const [vMaj, vMin, vPat] = pkgVersion.split('.').map(Number);
const pkgVersionCode = vMaj * 1000000 + vMin * 10000 + vPat * 10;

// التباين والهالة
const css = read('src/index.css');
ok(css.includes('@custom-variant dark (&:where(.dark, .dark *));'), 'dark: يتبع كلاس التطبيق');
ok(css.includes('.dark .bg-white'), 'بطاقة بيضاء لا تبقى بيضاء ليلاً');
ok(!css.includes('raqnova-glow') && !css.includes('raqnova-ray') && !css.includes('text-shadow'), 'لا هالة ضوء');
function lum(hex: string) {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
for (const [fg, bg, label] of [
  ['#0f172a', '#ffffff', 'فاتح أساسي'], ['#f1f5f9', '#0f172a', 'ليلي أساسي'],
  ['#f1f5f9', '#1e293b', 'بطاقة ليلية'], ['#334155', '#ffffff', 'ثانوي فاتح'],
  ['#cbd5e1', '#1e293b', 'ثانوي ليلي'], ['#ffffff', '#047857', 'زر أخضر'],
  ['#ffffff', '#dc2626', 'عدد أحمر'], ['#451a03', '#fef3c7', 'تجريبي فاتح'],
  ['#fef3c7', '#78350f', 'تجريبي ليلي']
] as const) ok(contrast(fg, bg) >= 4.5, `تباين ${label} ${contrast(fg, bg).toFixed(2)}`);

// الإعلانات: فوري عند الفتح ثم كل ٦ ساعات، وآخر نجاح فقط
const ann = read('src/lib/announcements.ts');
const bell = read('src/components/NotificationBell.tsx');
ok(bell.includes('refreshAnnouncements(true)'), 'فحص إعلان فوري عند الفتح');
ok(bell.includes('setInterval(refresh, ANNOUNCE_MIN_INTERVAL_MS)'), 'فحص كل ٦ ساعات');
ok(ann.includes('refreshInFlight'), 'فحص إعلان واحد في اللحظة');
ok(ann.indexOf('verifyAnnouncementFeed(parsed') < ann.indexOf('LAST_CHECK_KEY, JSON.stringify(now)'),
  'آخر فحص بعد نجاح موقّع فقط');
ok(bell.includes('data-testid="announcement-detail"') && bell.includes('selected.body')
  && bell.includes('object-contain'), 'الضغط يفتح الإعلان كاملاً بصورة غير مقصوصة');
ok(bell.includes('lowStockProducts(data.products)'), 'نقص المخزون داخل الجرس من مصدر الرئيسية');
ok(!/fresh\.push\([^)]*lowStock/.test(bell), 'لا صوت لنقص المخزون');

// الرئيسية والمصروفات
const dash = read('src/pages/Dashboard.tsx');
ok(!dash.includes('المستحق للمندوبين على المحل') && dash.indexOf('لوحة التحكم') > -1,
  'الرئيسية تبدأ بلوحة التحكم بلا بطاقتي مديونية/مندوبين');
const expensesSrc = read('src/pages/Expenses.tsx');
ok(expensesSrc.includes('data-testid="expense-add-category"') && expensesSrc.includes('إضافة صنف'),
  'خانة إضافة صنف في المصروفات');

// حالات الترخيص كلها
const { licenseBadge } = await import('../../src/lib/licenseDisplay');
eq(licenseBadge({ activated: true, type: 'permanent' }, 999).kind, 'activated', 'دائم بلا عدّاد');
eq(licenseBadge({ activated: true, type: 'permanent' }, 999).days, null, 'لا 999 للدائم');
eq(licenseBadge({ activated: true, type: 'yearly', expiresAt: localDay(12) }, 12).kind, 'temporary', 'سنوي بعدّاد'); // نسبي: الثابت 2027-01-01 كان ينفجر ٠٢:٠٠ القاهرة يومها
eq(licenseBadge({ activated: true, type: 'yearly', expiresAt: '2020-01-01' }, 0).kind, 'activation-expired', 'مؤقت منتهٍ');
eq(licenseBadge({ activated: false, type: 'trial' }, 30).days, 30, 'تجريبي 30');
eq(licenseBadge({ activated: false, type: 'trial' }, 0).kind, 'expired', 'تجريبي منتهٍ');
eq(licenseBadge(null, 5).kind, 'trial', 'بيانات قديمة بلا ترخيص = تجريبي');
eq(licenseBadge({ activated: true, type: 'full' }, 999).days, null, 'legacy full بلا عدّاد');
eq(licenseBadge({ activated: true, type: 'yearly' }, 999).kind, 'activation-expired', 'مؤقت بلا تاريخ لا يعرض 999');
const longExpiry = new Date(Date.now() + 1200 * 86400000).toISOString();
eq(licenseBadge({ activated: true, type: 'yearly', expiresAt: longExpiry }, 1200).kind, 'temporary', 'DAYS1200 سارٍ لا يظهر منتهيًا');
assert.ok((licenseBadge({ activated: true, type: 'yearly', expiresAt: longExpiry }, 1200).days || 0) >= 1199, 'DAYS1200 بعدّاد حقيقي');

// سلوك الجرس الحقيقي: تحديث جديد يعدّ ١، نقص المخزون لا يعدّ، الفتح يطفئ العدد
setupDom({
  storage: {
    'agri-plus-data': JSON.stringify(makeData({
      products: [
        { id: 'p1', name: 'صنف ناقص', currentStock: 1, minStock: 5, unit: 'عبوة' },
        { id: 'p2', name: 'صنف سالب', currentStock: -2, minStock: 0, unit: 'عبوة' },
        { id: 'p3', name: 'صنف كافٍ', currentStock: 9, minStock: 5, unit: 'عبوة' }
      ]
    })),
    'agri-update-last-manifest': JSON.stringify({ versionCode: pkgVersionCode + 10, version: `${vMaj}.${vMin}.${vPat + 1}` })
  },
  electron: { dbLoad: async () => ({ success: false }), dbSave: async () => ({ success: true }), getMachineId: async () => 'M1' }
});
const BellWrap = () => React.createElement(MemoryRouter, null, React.createElement(NotificationBell));
let app = await renderApp(BellWrap);
let doc: any = (globalThis as any).document;
eq(doc.querySelector('[data-testid="notification-unread-count"]')?.textContent, '1',
  'العدد للتحديث الجديد فقط رغم صنفين ناقصين');
await app.act(async () => {
  doc.querySelector('[data-testid="notification-bell"]').dispatchEvent(
    new (globalThis as any).window.MouseEvent('click', { bubbles: true }));
});
ok(!doc.querySelector('[data-testid="notification-unread-count"]'), 'العدد يختفي بعد فتح الإشعارات');
ok(doc.querySelector('[data-testid="bell-low-stock"]')?.textContent.includes('صنف ناقص'), 'نقص المخزون ظاهر في الجرس');
ok(doc.querySelector('[data-testid="bell-low-stock"]')?.textContent.includes('رصيد سالب'), 'الرصيد السالب موسوم');
ok(doc.querySelector('[data-testid="bell-update-item"]'), 'التحديث ما زال مدرجاً بعد إطفاء العدد');
await app.unmount();

// إضافة صنف مصروف سريعة حقيقية
setupDom({
  storage: { 'agri-plus-data': JSON.stringify(makeData()) },
  electron: { dbLoad: async () => ({ success: false }), dbSave: async () => ({ success: true }), getMachineId: async () => 'M1' }
});
app = await renderApp(Expenses);
doc = (globalThis as any).document;
const input = doc.querySelector('[data-testid="expense-add-category-input"]');
ok(input, 'حقل إضافة صنف موجود');
await app.act(async () => {
  const setter = Object.getOwnPropertyDescriptor((globalThis as any).window.HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, 'وقود توصيل');
  input.dispatchEvent(new (globalThis as any).window.Event('input', { bubbles: true }));
  input.dispatchEvent(new (globalThis as any).window.Event('change', { bubbles: true }));
});
await app.act(async () => {
  doc.querySelector('[data-testid="expense-add-category"]').dispatchEvent(
    new (globalThis as any).window.MouseEvent('click', { bubbles: true }));
});
eq(doc.querySelector('[data-testid="expense-category"]')?.value, 'وقود توصيل', 'الصنف الجديد مختار فوراً');
ok(JSON.parse((globalThis as any).localStorage.getItem('agri-expense-custom-categories') || '[]').includes('وقود توصيل'),
  'الصنف محفوظ ويسافر في التصدير الشامل');
await app.unmount();

// صورة الإعلان مستضافة على نفس أصل الإعلانات/التحديثات: CSP لازم يسمح بها في
// img-src وإلا المتصفح يحجب الصورة رغم سلامة التوقيع (فحص ما قبل بناء 1.7.45).
{
  const fs = await import('node:fs');
  const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)?.[1] || '';
  const imgSrc = csp.split(';').map(d => d.trim()).find(d => d.startsWith('img-src')) || '';
  ok(imgSrc.split(/\s+/).includes('https://abdelazeem2024.github.io'),
    'img-src يسمح بصورة الإعلان من أصل الإعلانات');
  ok(!imgSrc.split(/\s+/).includes('https:'), 'img-src مش مفتوح لكل https');
}

console.log(`PASS E1003: نقاط 1.7.45 — جرس/إعلان/مخزون/تباين/مصروفات/ترخيص — ${checks} فحصاً`);
