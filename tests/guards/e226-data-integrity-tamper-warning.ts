/** E226 (PH-12): بصمة على البيانات، وتعديل من بره ⇒ تحذير صريح على الشاشة، ومفيش فتح صامت. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData, STORAGE_KEY } from './lib/harness';
import { withIntegrity, verifyIntegrity, computeIntegrityHash } from '../../src/lib/dataIntegrity';
const now = '2026-12-14T00:00:00.000Z';
const base = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }]
});
// ١) البصمة بتشتغل: سليمة / معدَّلة / من غير بصمة
const sealed: any = withIntegrity(base);
assert.strictEqual(verifyIntegrity(sealed), 'ok', 'البيانات المختومة سليمة');
const tampered: any = JSON.parse(JSON.stringify(sealed));
tampered.customers[0].name = 'اسم متغيّر';
assert.strictEqual(verifyIntegrity(tampered), 'tampered', 'التعديل بيتكشف');
assert.strictEqual(verifyIntegrity({ customers: [] }), 'unsigned', 'بيانات قديمة بلا بصمة = unsigned مش tampered');
assert.notStrictEqual(computeIntegrityHash(sealed), computeIntegrityHash(tampered), 'البصمة بتتغيّر مع المحتوى');
// ٢) على الشاشة: ملف معدَّل ⇒ بوابة التحميل بتعرض تحذير التعديل
const tamperedFile: any = JSON.parse(JSON.stringify(sealed));
tamperedFile.customers[0].openingBalance = 999999;
setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(tamperedFile) } });
const React = await import('react');
const { MemoryRouter } = await import('react-router-dom');
const appMod: any = await import('../../src/App');
const Gate = appMod.LicenseGate;
const app = await renderApp(function Screen() {
  return React.createElement(MemoryRouter, null, React.createElement(Gate, null, React.createElement('div', null, 'محتوى')));
});
const text = (document.body.textContent || '');
assert.ok(/اتعدّلت من بره|مش مطابق للبصمة/.test(text), 'الشاشة بتقول إن الملف اتعدّل من بره: ' + text.slice(0, 300));
assert.ok(/استرجع نسخة احتياطية/.test(text), 'وفيها مسار استرجاع واضح');
console.log('PASS E226: بصمة على البيانات + تحذير «اتعدّلت من بره» على الشاشة مع مسار استرجاع');
// البوابة بتعيد المحاولة كل ١.٥ ثانية — بنفك المكوّن عشان العملية تقفل
await app.unmount();
