/** E216: التحقق من الترخيص على الهاتف بهوية الجهاز الحالية مش المحفوظة في البيانات. */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../../src/db/storage.ts', import.meta.url), 'utf8');
const fn = src.slice(src.indexOf('async function currentDeviceId'), src.indexOf('export async function enforceLicenseIntegrity'));
assert.ok(/getMobileDeviceId\(\)/.test(fn), 'لازم يقرا هوية الجهاز الحالية على الهاتف');
assert.ok(/isCapacitorNative\(\)/.test(fn), 'الفرع ده للهاتف صريح');
assert.ok(/from '\.\.\/lib\/mobileDeviceId'/.test(src), 'بيستورد getMobileDeviceId');
const idx = fn.indexOf('getMobileDeviceId');
const fallbackIdx = fn.lastIndexOf('return fallback');
assert.ok(idx < fallbackIdx, 'الهوية الحالية قبل الرجوع للمحفوظ');
console.log('PASS E216: هوية الجهاز الحالية (mobileDeviceId) هي اللي بتتحقق، والمحفوظ fallback أخير');
