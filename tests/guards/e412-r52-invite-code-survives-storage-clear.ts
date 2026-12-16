/**
 * E412 (r52 / AGP-235): كود الدعوة بيتغيّر بعد `localStorage.clear()`.
 * المقاس على r51: الكود في `localStorage['agp-invite-code']` بس ⇒ بعد المسح
 * `AGP-UVT2R-F5VAR` بقى `AGP-NBYAX-9EG6V`، والشاشة بتوعد إنه «فريد لحساب عميلك».
 */
import assert from 'node:assert';
import { setupDom, makeData } from './lib/harness';
console.log('E412 · AGP-235 · كود الدعوة يفضل بعد مسح التخزين');

const now = '2026-12-15T00:00:00.000Z';
const CODE = 'AGP-UVT2R-F5VAR';
setupDom({ storage: {
  'agri-plus-data': JSON.stringify(makeData({
    license: { activated: true, type: 'full', machineId: 'MACHINE-1', licenseCode: 'X' },
    settings: { name: 'محل', phone: '', address: '', currency: 'ج.م', profitPassword: '', inviteCode: CODE }
  }))
} });
const W = () => (globalThis as any).window;
W().alert = () => {};
W().confirm = () => true;
const mod: any = await import('../../src/pages/Rewards');
assert.strictEqual(typeof mod.getOrCreateInviteCode, 'function', 'فيه دالة كود الدعوة');
// الكود المثبَّت في بيانات البرنامج بيفضل بعد مسح اللوكال ستوريج
const first = mod.getOrCreateInviteCode('MACHINE-1', [], CODE);
assert.strictEqual(first, CODE, `الكود المثبَّت بيتقرا زي ما هو — طلع ${first}`);
W().localStorage.clear();
const second = mod.getOrCreateInviteCode('MACHINE-1', [], CODE);
assert.strictEqual(second, CODE,
  `بعد localStorage.clear() الكود لازم يفضل ${CODE} — طلع ${second}`);
console.log('PASS e412: كود الدعوة بيفضل بعد مسح التخزين المحلي');
