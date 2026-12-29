/**
 * E262 (R34 / E-05، قرار المالك): كلمة سر الأرباح.
 *  - مفيش افتراضية 1234 في أي مكان: صفر نص في الواجهة والمتجر وقاعدة البيانات.
 *  - أول فتح ⇒ شاشة تعيين + تأكيد، ومفيش دخول قبل التعيين.
 *  - عميل قديم عنده 1234 مخزَّنة ⇒ يتعامل «لسه معيّنش» ويطلب تعيين جديد.
 *  - بعد التعيين: الصح يفتح، والغلط يترفض.
 *  - التغيير من جوّه الصفحة يشتغل والقديمة تبطل.
 *  - «مسح كل البيانات» مرفوض بكلمة افتراضية أو فاضية.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
// كاش المتجر في الذاكرة بيفضل بين المقاطع — بنصفّره عشان كل مقطع يبدأ من بذره
const storeMod: any = await import('../../src/db/storage');
const gateMod: any = await import('../../src/lib/profitGate');
// كل مقطع جلسة جديدة: بوابة الأرباح (M-002) بتتقفل مع البذرة
const seed = (data: any) => { gateMod.lockProfit(); setupDom({ storage: { 'agri-plus-data': JSON.stringify(data) } }); storeMod.restoreMemoryCache(data); };

const now = '2026-12-14T00:00:00.000Z';
const base = (pw: string) => makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', profitPassword: pw }
});
const D = () => (globalThis as any).document;
const setVal = (el: any, v: string) => {
  Object.getOwnPropertyDescriptor((globalThis as any).window.HTMLInputElement.prototype, 'value')!.set!.call(el, v);
  el.dispatchEvent(new (globalThis as any).window.Event('input', { bubbles: true }));
};
const Profits = (await import('../../src/pages/Profits')).default;
const submit = async (app: any, form: any) => {
  await app.act(async () => { form.dispatchEvent(new (globalThis as any).window.Event('submit', { bubbles: true, cancelable: true })); });
  await app.act(async () => { await new Promise(r => setTimeout(r, 60)); });
};
const placeholders = () => [...D().querySelectorAll('input')].map((i: any) => i.placeholder || '');
/** يستنى لحد ما شرط على الشاشة يتحقق (الفحص async: PBKDF2) — مفيش مدة ثابتة */
async function waitFor(app: any, cond: () => boolean, ms = 15000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (cond()) return true;
    await app.act(async () => { await new Promise(r => setTimeout(r, 25)); });
  }
  return cond();
}

/** يستنى لحد ما قيمة محفوظة تظهر (أو المهلة تنتهي) — للحفظ غير المتزامن (PBKDF2/persist) */
async function waitForStored(app: any, read: () => any, ms = 2000): Promise<any> {
  const deadline = Date.now() + ms;
  let v = read();
  while (!v && Date.now() < deadline) {
    await app.act(async () => { await new Promise(r => setTimeout(r, 50)); });
    v = read();
  }
  return v;
}

// ── ١) مفيش 1234 في الواجهة ولا المتجر ولا قاعدة البيانات (تعليقات مستبعدة) ──
{
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.join(here, '../..');
  const files = [
    ...fs.readdirSync(path.join(root, 'src/pages')).filter(f => f.endsWith('.tsx')).map(f => 'src/pages/' + f),
    ...fs.readdirSync(path.join(root, 'src/store')).filter(f => f.endsWith('.tsx') || f.endsWith('.ts')).map(f => 'src/store/' + f),
    'electron/db.cjs'
  ];
  // (r53): الحارس كان بيفلاج أي «1234» في الكود، وده كان بيوقع على **نص شرح**
  // في Settings.tsx بيقول «ممنوع المتسلسل (123456)». النص ده مش كلمة سر
  // افتراضية — هو تحذير. الفحص بقى على الاستخدام الفعلي (قيمة افتراضية أو
  // مقارنة) مش على أي ذكر داخل جملة شرح.
  const hits = files.filter(rel => {
    const src = fs.readFileSync(path.join(root, rel), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    return src.split('\n').some(line => {
      if (!/1234/.test(line)) return false;
      if (/ممنوع|المتسلسل|المكرر|تحذير/.test(line)) return false;   // نص شرح
      // (المراجع، r53): الرقم كمان — `const DEFAULT_PIN = 1234` لازم يتصطاد،
      // مش النص بين علامات اقتباس بس.
      return /['"`]1234['"`]/.test(line)
        || /(^|[^0-9])1234([^0-9]|$)/.test(line)
        || /===\s*['"`]1234|=\s*['"`]1234/.test(line);
    });
  });
  assert.deepStrictEqual(hits, [], `ملفات فيها الكلمة الافتراضية 1234: ${hits.join('، ')}`);
}

// ── ٢) قاعدة جديدة (كلمة فاضية) ⇒ تعيين إجباري، مفيش دخول ──
{
  seed(base(''));
  const app = await renderApp(Profits);
  await waitFor(app, () => placeholders().includes('تأكيد كلمة المرور'));
  const ph = placeholders();
  assert.ok(ph.includes('تأكيد كلمة المرور'), `أول فتح ⇒ شاشة تعيين + تأكيد — الحقول: ${ph.join(' · ')}`);
  assert.ok(!ph.includes('كلمة المرور للمتابعة') && !ph.includes('كلمة المرور'), 'مفيش شاشة دخول قبل التعيين');
  assert.ok(!/صافي الربح/.test(D().body.textContent || ''), 'والأرباح نفسها مش ظاهرة');
  const inputs = [...D().querySelectorAll('input')];
  await app.act(async () => { setVal(inputs[0], '997711'); });
  await app.act(async () => { setVal(inputs[1], '997711'); });
  await submit(app, inputs[0].closest('form'));
  // e262 (جودة حارس، ١٦ ديسمبر): القراءة كانت على طول بعد الحفظ. تحت حمل
  // المعالج الحفظ (PBKDF2 + persist) لسه ما خلصش، فالسطر بيرجع «» والحارس
  // بيفشل — والمنتج سليم (PASS لوحده، FAIL بنفس الرسالة في التشغيل المتوازي).
  const stored = await waitForStored(app, () => savedData()?.settings?.profitPassword, 2000);
  assert.ok(stored && stored !== '997711' && stored !== '1234', `الكلمة اتخزنت مجزّأة — طلع «${stored}»`);
  // U-01: بعد التعيين كود استرجاع يتعرض مرة واحدة قبل الأرباح
  assert.ok(/كود استرجاع كلمة الأرباح/.test(D().body.textContent || ''), 'كود استرجاع بعد أول تعيين');
  assert.ok(savedData()?.settings?.profitRecoveryHash?.startsWith('pbkdf2$'), 'تجزئة كود الاسترجاع محفوظة');
  const ackBtn = [...D().querySelectorAll('button')].find((b: any) => /حفظته في مكانين/.test(b.textContent || ''));
  await app.act(async () => { ackBtn.dispatchEvent(new (globalThis as any).window.MouseEvent('click', { bubbles: true })); });
  assert.ok(/صافي الربح/.test(D().body.textContent || ''), 'وبعد تأكيد حفظ الكود الصفحة بتفتح');
  await app.unmount();
}

// ── ٣) عميل قديم عنده 1234 ⇒ يتعامل «لسه معيّنش» ──
{
  seed(base('1234'));
  const app = await renderApp(Profits);
  await waitFor(app, () => placeholders().includes('تأكيد كلمة المرور'));
  const ph = placeholders();
  assert.ok(ph.includes('تأكيد كلمة المرور'), `الكلمة الافتراضية القديمة ⇒ تعيين جديد — الحقول: ${ph.join(' · ')}`);
  assert.ok(!/صافي الربح/.test(D().body.textContent || ''), 'ومفيش دخول بكلمة معروفة');
  await app.unmount();
}

// ── ٤) بعد التعيين: الصح يفتح والغلط يترفض، والتغيير من الصفحة يشتغل ──
{
  const { hashPassword } = await import('../../src/lib/password');
  const hashed = await hashPassword('5511');
  seed({ ...base(''), settings: { ...base('').settings, profitPassword: hashed } });
  const app = await renderApp(Profits);
  const unlockInput = () => D().querySelector('input[type="password"]');
  await app.act(async () => { setVal(unlockInput(), '0000'); });
  await submit(app, unlockInput().closest('form'));
  assert.ok(!/صافي الربح/.test(D().body.textContent || ''), 'الكلمة الغلط ما بتفتحش');

  // المراجع (r54): الحارس كان بيتذبذب — PBKDF2 بيطول تحت الحمل. إعادة محاولة
  // على **الشرط** (الشاشة فتحت؟) بمهلة حقيقية، مش على النتيجة.
  let opened = false;
  for (let attempt = 0; attempt < 3 && !opened; attempt++) {
    await app.act(async () => { setVal(unlockInput(), '5511'); });
    await submit(app, unlockInput().closest('form'));
    opened = await waitFor(app, () => /صافي الربح|كود استرجاع كلمة الأرباح/.test(D().body.textContent || ''));
    // U-01: قديم بلا كود بياخده أول دخول ناجح قبل الأرباح
    const ack = [...D().querySelectorAll('button')].find((b: any) => /حفظته في مكانين/.test(b.textContent || ''));
    if (ack) await app.act(async () => { ack.dispatchEvent(new (globalThis as any).window.MouseEvent('click', { bubbles: true })); });
    opened = /صافي الربح/.test(D().body.textContent || '');
  }
  assert.ok(opened && /صافي الربح/.test(D().body.textContent || ''), 'والصح بتفتح');

  // التغيير من جوّه الصفحة
  const changeBtn = [...D().querySelectorAll('button')].find((b: any) => /تغيير كلمة/.test(b.textContent || ''));
  assert.ok(changeBtn, 'زرار «تغيير كلمة السر» جوّه الصفحة');
  await app.act(async () => { changeBtn.dispatchEvent(new (globalThis as any).window.MouseEvent('click', { bubbles: true })); });
  const pwInputs = [...D().querySelectorAll('input[type="password"]')];
  assert.ok(pwInputs.length >= 3, `خانات التغيير (الحالية/الجديدة/التأكيد) — لقينا ${pwInputs.length}`);
  await app.act(async () => { setVal(pwInputs[0], '5511'); });
  await app.act(async () => { setVal(pwInputs[1], '882211'); });
  await app.act(async () => { setVal(pwInputs[2], '882211'); });
  await submit(app, pwInputs[0].closest('form'));
  const { verifyPassword } = await import('../../src/lib/password');
  // التجزئة PBKDF2 غير متزامنة: ٦٠ مللي ثانية كانت كفاية على جهاز فاضي وبقت
  // بتفشل تحت الحمل — بنستنى النتيجة نفسها (٥ ثواني سقف) بدل مدة ثابتة.
  let after: any = { ok: false };
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    after = await verifyPassword('882211', savedData().settings.profitPassword);
    if (after.ok) break;
    await app.act(async () => { await new Promise(r => setTimeout(r, 40)); });
  }
  assert.strictEqual(after.ok, true, 'الكلمة الجديدة شغالة');
  const old: any = await verifyPassword('5511', savedData().settings.profitPassword);
  assert.strictEqual(old.ok, false, 'والقديمة بطلت');
  await app.unmount();
}

// ── ٥) المسح مرفوض بكلمة افتراضية أو فاضية ──
{
  seed(base('1234'));
  const app = await renderApp();
  (globalThis as any).window.confirm = () => true;
  let ok: any;
  await app.act(async () => { ok = await app.ctx().clearAllData('1234', 'حذف'); });
  assert.strictEqual(ok, false, 'المسح بكلمة افتراضية مرفوض');
  assert.ok((savedData().customers || []).length > 0, 'والبيانات ما اتمسحتش');
  await app.unmount();
}
console.log('PASS E262: مفيش 1234 · تعيين إجباري أول فتح · القديمة الافتراضية تطلب تعيين · الصح يفتح والغلط يترفض · التغيير من الصفحة · المسح مرفوض');
