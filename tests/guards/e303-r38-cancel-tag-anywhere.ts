/**
 * E303 (R38b / A-07 حالة حدّية): وسم «[ملغي …]» ممكن يجي جوّه الملاحظات مش
 * في أولها — الترحيل لازم يلاقيه في أي مكان.
 */
import assert from 'node:assert';
import { setupDom, makeData } from './lib/harness';

const iso = (d: string) => `${d}T00:00:00.000Z`;
const seed = makeData({
  savedAt: iso('2026-12-10'),
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: iso('2026-11-01'), updatedAt: iso('2026-11-01') }],
  returns: [{
    id: 'ret1', number: 'RET-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-02',
    items: [], subtotal: 200, total: 200, notes: 'بضاعة مكسورة [ملغي 2026-12-02] العميل رجّعها تاني',
    createdAt: iso('2026-12-02'), updatedAt: iso('2026-12-02')
  }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
const storage = await import('../../src/db/storage');
const data = storage.loadData();

const ret: any = (data.returns || [])[0];
assert.ok(ret.cancelledAt, `المرتجع اتوسم ملغي — cancelledAt = ${ret.cancelledAt}`);
assert.strictEqual(String(ret.cancelledAt).slice(0, 10), '2026-12-02', 'بتاريخ الوسم نفسه');
assert.ok(!/\[ملغي/.test(String(ret.notes || '')), `الوسم اتشال من النص — النص: ${ret.notes}`);
assert.ok(/بضاعة مكسورة/.test(String(ret.notes || '')), 'وباقي السبب مكانه');
assert.ok(/رجّعها تاني/.test(String(ret.notes || '')), 'والنص اللي بعد الوسم ما اتمسحش');

const rep = storage.getLastCancelledReturnMigrationReport();
assert.ok(rep && rep.cancelled === 1, `تقرير الترحيل بيقول ١ — طلع ${rep && rep.cancelled}`);
console.log('PASS E303: وسم «[ملغي]» بيترحّل من أي مكان في الملاحظة، مش من أولها بس');
