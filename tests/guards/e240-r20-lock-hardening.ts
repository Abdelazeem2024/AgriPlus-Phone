/** E240 (R20 + شمول المالك ١٦ ديسمبر ٢٠٢٦): تجزئة القفل في النسخة الشاملة وترجع بالاستيراد · تعيين رقم سري بيفعّل القفل. */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { stripSecretsForExport } from '../../src/db/storage';
import { decideGate } from '../../src/lib/appLockGate';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// ── ١) تجزئة القفل في النسخة الشاملة (تصدير/يومية/أمان) بقرار المالك ──
const out = stripSecretsForExport({
  invoices: [], settings: { profitPassword: 'secret', appLockPinHash: 'deadbeef' }
} as any);
assert.strictEqual((out.settings as any).appLockPinHash, 'deadbeef', 'تجزئة القفل في النسخة الشاملة');
assert.strictEqual((out.settings as any).profitPassword, 'secret', 'وكلمة سر الأرباح في النسخة الشاملة');
const json = JSON.stringify(out);
assert.ok(json.includes('deadbeef'), 'والتجزئة في نص الملف الشامل (ملف حساس ما يتشيّرش)');

// ── ٢) الاستيراد بيرجّع أقفال الملف (شمول) — مفيش فرض لقفل الجهاز الحالي ──
const storage = read('src/db/storage.ts');
assert.ok(!/appLockPinHash: \(current\.settings/.test(storage),
  'الاستيراد ما بيفرضش رقم قفل الجهاز الحالي فوق قفل الملف');
assert.ok(/resolveImportedLicense/.test(storage), 'وترخيص الملف بيتحقق قبل التفعيل التلقائي');

// ── ٣) تعيين رقم سري بيفعّل القفل، والرقم المتعيَّن بيفتح القفل ──
const settings = read('src/pages/Settings.tsx');
assert.ok(/hashPin\(lockPin\)[\s\S]{0,120}appLockPinHash: \w+, biometricLockEnabled: true/.test(settings),
  'تعيين رقم سري بيفعّل القفل معاه');
assert.ok(/تم تعيين الرقم السري البديل، والقفل بقى شغال/.test(settings),
  'والرسالة بتقول للمستخدم إن القفل بقى شغال');
// القرار انتقل لدالة نقية decideGate (E975) — بنقيسه سلوكياً وبنتأكد إن
// البوابة بتمرّر الحقلين الحقيقيين لها، بدل تفتيش تعبير inline قديم.
const pinOnly = decideGate({
  native: true, storageReady: true, loadFailed: false,
  biometricLockEnabled: false, appLockPinHash: 'deadbeef'
});
assert.strictEqual(pinOnly.enabled, true,
  'البوابة بتشتغل لو فيه رقم سري متعيَّن حتى لو المفتاح مااتعلّمش');
assert.strictEqual(pinOnly.phase, 'locked', 'ورقم سري وحده = مرحلة قفل بعد الجاهزية');
assert.strictEqual(pinOnly.showPin, true, 'وإدخال الرقم السري ظاهر');
const noLock = decideGate({ native: true, storageReady: true, loadFailed: false });
assert.strictEqual(noLock.enabled, false, 'بلا مفتاح وبلا رقم سري = القفل مطفي');
const gate = read('src/components/BiometricGate.tsx');
assert.ok(/decideGate\(\{[\s\S]{0,200}biometricLockEnabled: data\.settings\?\.biometricLockEnabled,[\s\S]{0,80}appLockPinHash: data\.settings\?\.appLockPinHash/.test(gate),
  'والبوابة بتمرّر إعدادات القفل الحقيقية لـdecideGate');
console.log('PASS E240: تجزئة القفل في النسخة الشاملة وترجع بالاستيراد، وتعيين رقم سري بيفعّل القفل');
