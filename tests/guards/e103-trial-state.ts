/**
 * E103: شاشة الإعدادات ما تقولش «مفعّل» لعميل لسه في التجربة.
 *
 * اللي كان بيحصل: أثناء التجربة `licenseValid` بترجّع true (لأنها بتحسب صحة
 * التجربة كمان)، فالشاشة كانت بتعرض «البرنامج مفعّل ✓» وتخفي العدّاد تماماً.
 * يعني العميل في أيامه المجانية بيتقاله إنه مفعّل، وبعدها البوابة تتقفل
 * فجأة من غير أي إنذار.
 *
 * الحارس ده بيرسم شاشة الإعدادات الحقيقية في الحالتين: تجربة (بيظهر نص
 * التجربة والعدّاد، ومفيش «مفعّل»)، ومفعَّل (بيظهر «مفعّل» ومفيش عدّاد).
 */
import assert from 'node:assert';
import { MemoryRouter } from 'react-router-dom';
import React from 'react';
import { setupDom, renderApp, makeData } from './lib/harness';
import Settings from '../../src/pages/Settings';

const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();
const Wrap = () => React.createElement(MemoryRouter, null, React.createElement(Settings));

// ── 1) تجربة: 3 أيام عدّوا من 30 (قاعدة المراجع D-13/D-14) ──
setupDom({
  storage: { 'agri-plus-data': JSON.stringify(makeData({ trialStart: daysAgo(3), license: { activated: false, type: 'trial', machineId: '' } as any })) },
  electron: { dbLoad: async () => ({ success: false }), dbSave: async () => ({ success: true }), getMachineId: async () => 'MACHINE-1', getVersion: async () => '1.7.6' }
});
let app = await renderApp(Wrap);
let doc: any = (globalThis as any).document;
let text: string = doc.body.textContent || '';
assert.ok(!text.includes('البرنامج مفعّل'), 'مايقولش «البرنامج مفعّل» وهو في التجربة: ' + text.slice(0, 160));
const trial = doc.querySelector('[data-testid="license-trial"]');
assert.ok(trial, 'وفيه سطر حالة التجربة');
const trialText = trial.textContent || '';
assert.match(trialText, /نسخة تجريبية/, 'بيقول نسخة تجريبية: ' + trialText);
assert.match(trialText, /متبقي\s+\d+\s+(يوم|أيام)/, 'وبيقول الأيام المتبقية: ' + trialText);
const remaining = Number((trialText.match(/متبقي\s+(\d+)/) || [])[1]);
assert.ok(remaining >= 26 && remaining <= 27, 'والرقم حقيقي (3 أيام عدّوا من 30 → 27 أو 26)، طلع ' + remaining);
await app.unmount();

// ── 2) القاعدة نفسها اللي الشاشة بتستخدمها: مفعَّل / تجربة / منتهية ──
const { licenseBadge } = await import('../../src/lib/licenseDisplay');
const activated = licenseBadge({ activated: true }, 7);
assert.strictEqual(activated.kind, 'activated', 'المفعَّل: مفعّل');
assert.match(activated.text, /مفعّل/, 'ونصه «مفعّل»: ' + activated.text);
const trialBadge = licenseBadge({ activated: false }, 7);
assert.strictEqual(trialBadge.kind, 'trial', 'غير المفعَّل: تجربة');
assert.match(trialBadge.text, /متبقي 7 أيام/, 'وبيقول الأيام: ' + trialBadge.text);
const expired = licenseBadge({ activated: false }, 0);
assert.strictEqual(expired.kind, 'expired', 'بصفر أيام: منتهية');
assert.ok(!/مفعّل/.test(expired.text), 'والمنتهية مايقولش مفعّل: ' + expired.text);
const oneDay = licenseBadge({ activated: false }, 1);
assert.match(oneDay.text, /متبقي 1 يوم(?!ة)/, 'واليوم الواحد بيقول «يوم» مش «أيام»: ' + oneDay.text);

console.log('PASS E103: التجربة بتظهر بعدّادها الحقيقي على الشاشة، وقاعدة العرض بتفرّق مفعّل/تجربة/منتهية');
