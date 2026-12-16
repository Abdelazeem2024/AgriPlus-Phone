/**
 * E301 (R38 / A-12): تعديل الرصيد الافتتاحي حركة فلوس — سطر التدقيق لازم
 * يحمل المبلغ وتاريخ الأثر، مش `amount = null`.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const D = () => (globalThis as any).document;
const Win = () => (globalThis as any).window;
const setInput = (el: any, v: string) => {
  Object.getOwnPropertyDescriptor(Win().HTMLInputElement.prototype, 'value')!.set!.call(el, v);
  el.dispatchEvent(new (Win().Event)('input', { bubbles: true }));
};

setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }]
})) } });
const alerts: string[] = [];
Win().alert = (m: string) => { alerts.push(String(m)); };
Win().confirm = () => true;

const React = await import('react');
const { MemoryRouter } = await import('react-router-dom');
const Customers = (await import('../../src/pages/Customers')).default;
const app = await renderApp(() => React.createElement(MemoryRouter, null, React.createElement(Customers)));

const rows = [...D().querySelectorAll('tr')];
const custRow: any = rows.find((r: any) => /عميل/.test(r.textContent || ''));
assert.ok(custRow, 'صف العميل موجود');
const editBtn = [...custRow.querySelectorAll('button')].find((b: any) => b.querySelector('svg'));
assert.ok(editBtn, 'زرار تعديل العميل موجود');
await app.act(async () => { editBtn.dispatchEvent(new (Win().MouseEvent)('click', { bubbles: true })); });

const openingInput = D().querySelector('input[placeholder^="رصيد افتتاحي"]');
assert.ok(openingInput, 'خانة الرصيد الافتتاحي موجودة');
await app.act(async () => { setInput(openingInput, '300'); });

const form = D().querySelector('form');
assert.ok(form, 'نموذج العميل موجود');
await app.act(async () => { form.dispatchEvent(new (Win().Event)('submit', { bubbles: true, cancelable: true })); });
// جودة حارس (١٦ ديسمبر): مهلة قصيرة قبل قراءة التخزين (كانت على طول بعد الـsubmit)
await app.act(async () => { await new Promise(r => setTimeout(r, 150)); });

const d = savedData();
assert.strictEqual(Number(d.customers[0].openingBalance), 300, `الرصيد الافتتاحي اتسجل ٣٠٠ — طلع ${d.customers[0].openingBalance}`);
const line = (d.auditLogs || []).find((a: any) => a.entity === 'customer' && a.entityId === 'c1');
assert.ok(line, 'فيه سطر تدقيق لتعديل العميل');
assert.strictEqual(Number(line.amount), 300, `سطر التدقيق بيحمل المبلغ ٣٠٠ — طلع ${line.amount}`);
assert.ok(line.effectDate, `وفيه تاريخ أثر — طلع ${line.effectDate}`);
assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(String(line.effectDate)), `تاريخ الأثر بصيغة تاريخ — ${line.effectDate}`);
assert.strictEqual(line.direction, 'in', 'اتجاهه «داخل»');
assert.ok(/عميل/.test(String(line.party || '')), `فيه الطرف — طلع ${line.party}`);

await app.unmount();
console.log('PASS E301: تعديل الرصيد الافتتاحي بيكتب مبلغ وتاريخ أثر في سطر التدقيق');
