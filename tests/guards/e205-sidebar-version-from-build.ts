/** E205: رقم الإصدار في الشريط من package.json مش ثابت في الكود. */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../../src/components/Sidebar.tsx', import.meta.url), 'utf8');
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
assert.ok(!/الإصدار\s*1\.\d+\.\d+/.test(src), 'ممنوع رقم إصدار مكتوب بالثابت في الشريط');
assert.ok(/from '\.\.\/\.\.\/package\.json'/.test(src), 'الشريط لازم يقرا الإصدار من package.json');
assert.ok(/\{String\(appVersion\)\}/.test(src), 'الشريط لازم يعرض appVersion');
assert.ok(/^\d+\.\d+\.\d+$/.test(pkg.version), `إصدار package.json صالح: ${pkg.version}`);
console.log(`PASS E205: الشريط بيعرض الإصدار ${pkg.version} من package.json`);
