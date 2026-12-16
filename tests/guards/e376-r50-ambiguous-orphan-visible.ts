/**
 * E376 (r50 / X-02 الشق التاني): «اسمين متطابقين» — ممنوع التخمين **وممنوع السكوت**.
 *
 * المقاس على r49: عميلين اسمهم «أحمد» + فاتورة ٢٠٠ بمعرّف شارد بنفس الاسم ⇒
 *   - مفيش تخمين (الفاتورة ما اتربطتش بأي واحد) ✅
 *   - بس **صفر وسم**: كشف العميلين «لا توجد حركات» بلا تنبيه، قايمة العملاء ساكتة،
 *     وقايمة الفواتير بتعرض الفاتورة باسم «أحمد» كأنها عميل سليم.
 * يعني المحل عنده فاتورة ٢٠٠ معلّقة ومش عارف.
 *
 * القرار: الفاتورة تفضل مش محسوبة لأي حد، وتتحاذر في التلات شاشات.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const cust = (id: string, name: string) => ({
  id, name, phone: '', address: '', region: '', notes: '', status: 'active',
  openingBalance: 0, createdAt: now, updatedAt: now
});

const seeded = makeData({
  customers: [cust('c1', 'أحمد'), cust('c2', 'أحمد'), cust('c3', 'سامي')],
  invoices: [
    // معرّف شارد + اسم متطابق مع **أكتر من عميل** ⇒ ممنوع يتنسب لأي حد
    { id: 'inv-amb', number: 'INV-1', customerId: 'ghost-1', customerName: 'أحمد', date: '2026-12-10',
      items: [], subtotal: 200, discount: 0, total: 200, paid: 0, remaining: 200, notes: '', createdAt: now, updatedAt: now },
    // معرّف شارد + اسم بيطابق عميل واحد ⇒ يتطابق بالاسم ويتحسب (سلوك X-01)
    { id: 'inv-one', number: 'INV-2', customerId: 'ghost-2', customerName: 'سامي', date: '2026-12-11',
      items: [], subtotal: 150, discount: 0, total: 150, paid: 0, remaining: 150, notes: '', createdAt: now, updatedAt: now }
  ]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });

const { isAmbiguousOrphan, ambiguousOrphanRows, customerAmbiguousWarnings, buildCustomerStatement } =
  await import('../../src/lib/statement');
const storage: any = await import('../../src/db/storage');
storage.restoreMemoryCache?.(null);
const data = storage.loadData();

assert.strictEqual(typeof isAmbiguousOrphan, 'function',
  'r49: مفيش أي تصنيف لحالة «معرّف شارد + اسم متطابق مع أكتر من عميل» — لا في الطبقة المشتركة ولا على أي شاشة');

// ١) المنطق: معلّقة، مش محسوبة لأي حد، ومسمّاة
const amb = data.invoices.find((i: any) => i.id === 'inv-amb');
assert.strictEqual(isAmbiguousOrphan(amb, data), true, 'الفاتورة معلّقة (اسم مكرر) — مفيش تخمين');
assert.strictEqual(ambiguousOrphanRows(data).invoices.length, 1, 'صف واحد معلّق مسمّى');
for (const c of data.customers.filter((x: any) => x.name === 'أحمد')) {
  const st = buildCustomerStatement(c, data, 'summary');
  assert.strictEqual(st.balance, 0, `رصيد ${c.id} صفر — الفاتورة المعلّقة ما اتنسبتش له (طلع ${st.balance})`);
  assert.strictEqual(customerAmbiguousWarnings(c, data), 1, `وعليه تحذير واحد (${c.id})`);
}
const sami = buildCustomerStatement(data.customers.find((c: any) => c.id === 'c3'), data, 'summary');
assert.strictEqual(sami.balance, 150, `والحالة اللي مطابقة واحدة لسه بتتحسب (١٥٠) — طلع ${sami.balance}`);

// ٢) قايمة الفواتير: وسم ظاهر على الفاتورة المعلّقة
const React = await import('react');
const { MemoryRouter, Routes, Route } = await import('react-router-dom');
const { default: Invoices } = await import('../../src/pages/Invoices');
const { default: Customers } = await import('../../src/pages/Customers');
const { default: CustomerStatement } = await import('../../src/pages/CustomerStatement');

const wrap = (path: string, pattern: string, Comp: any) => {
  const Wrap = () => React.createElement(MemoryRouter, { initialEntries: [path] },
    React.createElement(Routes, null, React.createElement(Route, { path: pattern, element: React.createElement(Comp) })));
  return Wrap;
};

const invApp = await renderApp(wrap('/invoices', '/invoices', Invoices));
const doc = (globalThis as any).document;
const invBadges = doc.querySelectorAll('[data-testid="orphan-ambiguous-badge"]');
assert.ok(invBadges.length >= 1, 'قايمة الفواتير فيها وسم على الفاتورة المعلّقة');
assert.match(String(invBadges[0].textContent || ''), /الاسم متطابق مع أكتر من عميل/,
  'ونص الوسم بيقول السبب: ' + String(invBadges[0].textContent || ''));
await invApp.unmount();

// ٣) قايمة العملاء: وسم على الاتنين
const custApp = await renderApp(wrap('/customers', '/customers', Customers));
const custBadges = (globalThis as any).document.querySelectorAll('[data-testid="ambiguous-orphan-customer-badge"]');
assert.strictEqual(custBadges.length, 2, `وسم على العميلين الاتنين — طلع ${custBadges.length}`);
assert.match(String(custBadges[0].textContent || ''), /مش قادر أحدد أنها لمين/,
  'ونصه بيقول إننا مش قادرين نحدد: ' + String(custBadges[0].textContent || ''));
await custApp.unmount();

// ٤) كشف العميل: تحذير ظاهر بدل «لا توجد حركات» الصامتة
const stApp = await renderApp(wrap('/customers/c1/statement', '/customers/:id/statement', CustomerStatement));
const stBadge = (globalThis as any).document.querySelector('[data-testid="ambiguous-orphan-statement-badge"]');
assert.ok(stBadge, 'كشف العميل فيه تحذير ظاهر');
assert.match(String(stBadge!.textContent || ''), /فاتورة باسمك معرّفها مش موجود/, 'وبنص واضح: ' + String(stBadge!.textContent || ''));
await stApp.unmount();

console.log('PASS E376: اسمين متطابقين ⇒ مفيش تخمين (الرصيد صفر للاتنين) + وسم في قايمة الفواتير وقايمة العملاء وكشف العميل · والحالة المطابقة لواحد لسه بتتحسب');
