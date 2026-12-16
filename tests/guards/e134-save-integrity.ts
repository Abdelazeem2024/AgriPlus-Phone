/**
 * E134: فقد البيانات — الحفظ الصامت والكتابة المتزامنة.
 *
 * عيبان مقيسان (مراجعة مستقلة، ١٣ ديسمبر):
 *  ١) نداءان في نفس اللحظة (تحصيل ١٠٠ + ٢٠٠) كانوا بيبنوا على نفس لقطة الحالة،
 *     فالكتابة التانية تمسح الأولى ⇒ سجل واحد بـ٢٠٠.
 *  ٢) `saveData` كانت بترجّع `true` والكتابة الفعلية بتتأجل ١٥٠ مللي، ولو القرص
 *     رفض كان الفشل بيتكتب في الكونسول بس — صاحب المحل يسجّل فاتورة ويطمن، وبكرة
 *     يلاقيها راحت.
 *
 * الحارس بيقيس الاتنين من المسار الحقيقي:
 *  - تحصيلان في نفس اللحظة ⇒ سجلين، ١٠٠ و٢٠٠.
 *  - جسر القرص بيرفض الحفظ (زي Electron) ⇒ المستخدم بيشوف رسالة فشل الحفظ وطلب
 *    نسخة احتياطية، مش حفظ صامت ناجح.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData, STORAGE_KEY } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }]
});
const diskRefuses = { error: '' };
setupDom({
  storage: { [STORAGE_KEY]: JSON.stringify(seeded) },
  electron: {
    dbLoad: async () => ({ success: true, data: JSON.parse(JSON.stringify(seeded)) }),
    // القرص بيرفض كل حفظ — زي قرص ممتلئ أو ملف مقفول
    dbSave: async () => ({ success: false, error: diskRefuses.error || 'القرص ممتلئ' })
  }
});
const W = () => (globalThis as any).window;
const alerts: string[] = [];
W().alert = (m: string) => { alerts.push(String(m)); };
W().confirm = () => true;

const app = await renderApp();
const ctx = () => app.ctx();

// ── ١) نداءان في نفس اللحظة ────────────────────────────────────────────
await app.act(async () => {
  ctx().addCollection({ customerId: 'c1', customerName: 'عميل', amount: 100, date: '2026-12-12', notes: 'أول' } as any, { asAdvance: true });
  ctx().addCollection({ customerId: 'c1', customerName: 'عميل', amount: 200, date: '2026-12-12', notes: 'تاني' } as any, { asAdvance: true });
});
const cols = savedData().collections || [];
assert.strictEqual(cols.length, 2, 'تحصيلان في نفس اللحظة = سجلان، العدد: ' + cols.length);
assert.deepStrictEqual(
  cols.map((c: any) => Number(c.amount)).sort((a: number, b: number) => a - b),
  [100, 200],
  'المبالغ ١٠٠ و٢٠٠ محفوظة، مش واحد بـ٢٠٠'
);

// ── ٢) القرص بيرفض: المستخدم لازم يعرف ─────────────────────────────────
alerts.length = 0;
await app.act(async () => {
  ctx().addCollection({ customerId: 'c1', customerName: 'عميل', amount: 50, date: '2026-12-12', notes: 'تالت' } as any, { asAdvance: true });
  // الكتابة الفعلية مؤجلة ١٥٠ مللي — بنستنى تكتمل
  await new Promise((r) => setTimeout(r, 300));
});
const failure = alerts.find((a) => a.includes('الحفظ على الجهاز فشل'));
assert.ok(failure, 'المستخدم شاف رسالة فشل الحفظ، مش حفظ صامت: ' + JSON.stringify(alerts));
assert.ok(failure!.includes('نسخة احتياطية'), 'والرسالة بتطلب نسخة احتياطية فوراً: ' + failure);
assert.ok(failure!.includes('رفضت الحفظ'), 'وبتقول إن قاعدة البيانات هي اللي رفضت: ' + failure);

// رسالة واحدة مش مع كل حفظ
alerts.length = 0;
await app.act(async () => {
  ctx().addCollection({ customerId: 'c1', customerName: 'عميل', amount: 70, date: '2026-12-12', notes: 'رابع' } as any, { asAdvance: true });
  await new Promise((r) => setTimeout(r, 300));
});
assert.strictEqual(alerts.filter((a) => a.includes('الحفظ على الجهاز فشل')).length, 0, 'رسالة الفشل ما اتكررتش مع كل حفظ');

await app.unmount();
console.log('PASS E134: تحصيلان في نفس اللحظة اتحفظوا الاتنين (١٠٠+٢٠٠)، ورفض القرص للحفظ بيوصل للمستخدم برسالة وطلب نسخة احتياطية مرة واحدة');
