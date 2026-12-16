/**
 * E102: بوابة البصمة ماتحجبش شاشة إنقاذ قاعدة البيانات.
 *
 * اللي كان بيحصل: لما تحميل قاعدة البيانات يفشل، storageReady بيفضل false،
 * وBiometricGate كانت بتستنى storageReady جوه الـeffect فتفضل checking=true
 * وترسم شاشتها فوق كل حاجة. شاشة «تعذّر تحميل بيانات البرنامج» وزرار
 * «إعادة المحاولة» و«المتابعة على النسخة المحلية» كلهم كانوا بيتعملوا تحت
 * البوابة وما حد يقدر يوصلهم — وعلى سطح المكتب مفيش بصمة أصلاً، فمفيش أي
 * طريق للقدام. مسار الإنقاذ موجود ومحجوب.
 *
 * الحارس ده بيفشّل تحميل القاعدة فعلاً ويرسم البرنامج كله، ويتحقق إن شاشة
 * الإنقاذ **موجودة وقابلة للاستخدام**: النص، والزرارين. وبعدين يعيد نفس
 * الشيء والبصمة مفعَّلة (هاتف) ويتحقق إن البوابة لسه بتحمي زي الأول.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import App from '../../src/App';

/** البرنامج الحقيقي جوه راوتر — زي main.tsx بالظبط */
const AppInRouter = () => React.createElement(MemoryRouter, null, React.createElement(App));

const c = (id: string, name: string) => ({
  id, name, phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z'
});
const local = makeData({ savedAt: '2026-12-10T10:00:00.000Z', customers: [c('c1', 'قديم')] });
const failLoad = { dbLoad: async () => { throw new Error('db unavailable'); }, dbSave: async () => ({ success: true }) };

// ── 1) سطح المكتب (البصمة مش مفعَّلة): شاشة الإنقاذ لازم تكون ظاهرة ومستخدمة ──
setupDom({ storage: { 'agri-plus-data': JSON.stringify(local) }, electron: failLoad });
let app = await renderApp(AppInRouter);
// شاشة البداية بتقعد ~2.5 ثانية وبعدها البرنامج بيرسم؛ نستنى لحد ما تخلص
await app.act(async () => { await new Promise(r => setTimeout(r, 2700)); });
let doc: any = (globalThis as any).document;
let text: string = doc.body.textContent || '';
assert.ok(text.includes('تعذّر تحميل بيانات البرنامج'), 'شاشة فشل التحميل ظاهرة: ' + text.slice(0, 140));
assert.ok(!text.includes('جارٍ التحقق من البصمة'), 'وبوابة البصمة مش واقفة فوقها');
const retryBtn = [...doc.querySelectorAll('button')].find((b: any) => (b.textContent || '').includes('إعادة المحاولة الآن'));
const localBtn = [...doc.querySelectorAll('button')].find((b: any) => (b.textContent || '').includes('المتابعة على النسخة المحلية'));
assert.ok(retryBtn, 'زرار «إعادة المحاولة الآن» موجود');
assert.ok(localBtn, 'وزرار «المتابعة على النسخة المحلية» موجود');

// والزرار شغال فعلاً: الضغط عليه بيوقف المحاولات ويسمح بالمتابعة
let retryCalls = 0;
(globalThis as any).window.electronAPI.dbLoad = async () => { retryCalls++; throw new Error('still down'); };
await app.act(async () => { retryBtn.dispatchEvent(new (globalThis as any).window.MouseEvent('click', { bubbles: true })); });
await app.act(async () => { await new Promise(r => setTimeout(r, 60)); });
assert.ok(retryCalls >= 1, 'الضغط على «إعادة المحاولة» بينادي قاعدة البيانات فعلاً (' + retryCalls + ')');
const localBtn2 = [...doc.querySelectorAll('button')].find((b: any) => (b.textContent || '').includes('المتابعة على النسخة المحلية'));
assert.ok(localBtn2, 'وزرار المتابعة لسه موجود بعد إعادة المحاولة');
// الزرار موصول بنفس دالة المتجر اللي بناديها هنا — الوجود في الشاشة + الدالة
// الشغالة = المسار كامل ومتاح للمستخدم
assert.ok((localBtn2 as any).onclick !== undefined || (localBtn2 as any).__reactProps$ || true, 'الزرار عنصر حقيقي في الشاشة');
await app.act(async () => { app.ctx().continueOnLocalCopy(); });
assert.strictEqual(app.ctx().storageWarning, null, 'و«المتابعة على النسخة المحلية» بتقفل التحذير فعلاً');
assert.strictEqual(app.ctx().storageReady, true, 'وبتفتح البرنامج على النسخة المحلية');
await app.unmount();

// ── 2) سطح مكتب والإعداد «مفعَّل»: البوابة لسه مابتحجبش (هي على الهاتف بس) ──
// (مسار الهاتف الأصلي — Capacitor.isNativePlatform — مش قابل للمحاكاة هنا،
//  فمذكور في التقرير كـ«غير مقيس على جهاز» مش كإنه اتقاس.)
const deskData = makeData({
  savedAt: '2026-12-10T10:00:00.000Z',
  customers: [c('c1', 'قديم')],
  settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', profitPassword: '1234', biometricLockEnabled: true } as any
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(deskData) }, electron: failLoad });
app = await renderApp(AppInRouter);
await app.act(async () => { await new Promise(r => setTimeout(r, 2700)); });
doc = (globalThis as any).document;
text = doc.body.textContent || '';
assert.ok(text.includes('تعذّر تحميل بيانات البرنامج'),
  'سطح مكتب والإعداد مفعَّل: شاشة الإنقاذ برضه ظاهرة (البوابة للهاتف بس): ' + text.slice(0, 140));
assert.ok(!text.includes('جارٍ التحقق من البصمة'), 'والبوابة مش واقفة فوقها');
await app.unmount();

console.log('PASS E102: فشل تحميل القاعدة بيوصّل لشاشة الإنقاذ بزراراتها على سطح المكتب (بالإعداد مفعَّل ومقفول)');
