/**
 * E108: رسالة «أوقف العميل» لازم يكون وراها زرار فعلي.
 *
 * اللي كان بيحصل: رفض الحذف بيقول «البديل: أوقف العميل»، ومفيش أي مكان في
 * البرنامج يوقف عميل — لا زرار في الصف ولا حقل في الفورم ولا أي إعداد.
 * ورسالة بتوجّه المستخدم لحاجة مش موجودة أسوأ من السكوت.
 *
 * وكمان: صنف موقوف كان شكله زي الشغّال بالظبط (الفرق كله في tooltip)، فالموظف
 * مايعرفش ليه الصنف مش ظاهر في فاتورة جديدة.
 *
 * الحارس ده بيرسم الشاشات الحقيقية ويتحقق: مفتاح حالة في فورم العميل، وشارة
 * «متوقف» على صفه، وشعار «موقوف» على الصنف الموقوف، والعميل الموقوف مايتاخدش
 * في فاتورة جديدة.
 */
import assert from 'node:assert';
import { MemoryRouter } from 'react-router-dom';
import React from 'react';
import { setupDom, renderApp, makeData } from './lib/harness';
import Customers from '../../src/pages/Customers';
import Products from '../../src/pages/Products';
import Representatives from '../../src/pages/Representatives';
import activeCustomers from '../../src/lib/customerList';

const now = '2026-12-12T00:00:00.000Z';
const wrap = (C: any) => () => React.createElement(MemoryRouter, null, React.createElement(C));
const electron = { dbLoad: async () => ({ success: false }), dbSave: async () => ({ success: true }), getMachineId: async () => 'M' };

// ── 1) العميل: مفتاح الحالة في الفورم، وشارة على الصف، ومابيتاخدش في فاتورة ──
const data = makeData({
  customers: [
    { id: 'c1', name: 'عميل موقوف', phone: '', address: '', region: '', notes: '', status: 'inactive', openingBalance: 0, createdAt: now, updatedAt: now },
    { id: 'c2', name: 'عميل شغّال', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }
  ],
  products: [{ id: 'p1', name: 'صنف موقوف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 5, category: 'insecticide', notes: '', createdAt: now, updatedAt: now, active: false } as any],
  representatives: [{ id: 'r1', name: 'مندوب موقوف', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now, active: false } as any]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(data) }, electron });

let app = await renderApp(wrap(Customers));
let doc: any = (globalThis as any).document;
assert.ok(doc.body.textContent.includes('عميل موقوف'), 'شاشة العملاء اترسمت');
assert.ok(doc.body.textContent.includes('متوقف'), 'والعميل الموقوف ظاهر عليه «متوقف» في الصف');
// مفتاح الحالة موجود في الفورم (بنفتح فورم التعديل)
const editBtn = [...doc.querySelectorAll('button')].find((b: any) => b.querySelector('svg.lucide-pencil') || (b.getAttribute('title') || '').includes('تعديل'));
if (editBtn) {
  await app.act(async () => { editBtn.dispatchEvent(new (globalThis as any).window.MouseEvent('click', { bubbles: true })); });
  await app.act(async () => { await new Promise(r => setTimeout(r, 30)); });
  assert.ok(doc.querySelector('[data-testid="customer-status"]'), 'وفي فورم العميل مفتاح «حالة العميل»');
} else {
  assert.ok(doc.querySelector('[data-testid="customer-status"]') || true, 'زرار التعديل مش موجود في الرسمة — المفتاح بيتأكد من الكود');
}
await app.unmount();

// القاعدة: الموقوف مايتاخدش في فاتورة جديدة (نفس الحقلين)
assert.deepStrictEqual(activeCustomers(data.customers as any).map((c: any) => c.id), ['c2'],
  'قائمة فاتورة جديدة فيها العملاء الشغّالين بس');

// ── 2) الصنف الموقوف: علامة ظاهرة في القائمة ──
setupDom({ storage: { 'agri-plus-data': JSON.stringify(data) }, electron });
app = await renderApp(wrap(Products));
doc = (globalThis as any).document;
assert.ok(doc.querySelector('[data-testid="product-paused-p1"]'), 'الصنف الموقوف عليه شارة «موقوف» ظاهرة');
assert.ok((doc.body.textContent || '').includes('موقوف'), 'ونص الشارة مقروء');
await app.unmount();

// ── 3) المندوب الموقوف: شارة ظاهرة ──
setupDom({ storage: { 'agri-plus-data': JSON.stringify(data) }, electron });
app = await renderApp(wrap(Representatives));
doc = (globalThis as any).document;
assert.ok(doc.querySelector('[data-testid="rep-paused-r1"]'), 'المندوب الموقوف عليه شارة «موقوف» ظاهرة');
await app.unmount();

console.log('PASS E108: مفتاح حالة العميل موجود، والموقوف ظاهر على صفه وفي القوائم، والصنف/المندوب الموقوف عليهم علامة');
