/**
 * E947 (1.7.48، قرار المالك ٢٩ ديسمبر — يلغي قرار ١٣ ديسمبر «مايتحذفش»):
 * المرتجع **الملغي** سجلّه يتحذف بزرار حذف وتأكيد يسمّي العميل والمبلغ —
 * حذف سجل فقط بلا عكس تاني (أثره اتسحب وقت الإلغاء)، وسطر تدقيق بالمبلغ.
 * الملغي اللي عليه كاش غير مردود حذفُه مرفوض لحد الحسم (بيغطيه e1008).
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';

console.log('E947 · قرار المالك ٢٩ ديسمبر · سجل المرتجع الملغي يتحذف بلا عكس تاني');

const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-15T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active',
  openingBalance: 0, createdAt: now, updatedAt: now };
const cancelledReturn = { id: 'ret-c1', invoiceId: 'inv-gone', customerId: 'c1', customerName: 'عميل', date: '2026-12-02',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 }],
  total: 100, refundAmount: 0, cancelledAt: '2026-12-03T00:00:00.000Z', notes: '', createdAt: now, updatedAt: now };

const seed: any = makeData({ products: [{ ...prod }], customers: [{ ...cust }], returns: [{ ...cancelledReturn }] });
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
const W = () => (globalThis as any).window;
const alerts: string[] = [];
W().alert = (m: string) => { alerts.push(String(m)); };
const confirms: string[] = [];
W().confirm = (m: string) => { confirms.push(String(m)); return true; };

const app = await renderApp();
const ctx: any = app.ctx();
const returns = () => savedData()?.returns || [];
const stock = () => savedData().products.find((x: any) => x.id === 'p1').currentStock;

let result: any = false;
await app.act(async () => { result = ctx.deleteReturn('ret-c1'); });
assert.strictEqual(result, true, 'deleteReturn على مرتجع ملغي بيحذف السجل (قرار ٢٩ ديسمبر)');
assert.strictEqual(returns().length, 0, 'والصف اتحذف من السجل');
assert.strictEqual(stock(), 0, 'والمخزون ما اتحركش — مفيش عكس تاني، طلع ' + stock());
assert.ok(confirms.some(m => m.includes('عميل') && m.includes('100')),
  'وتأكيد الحذف سمّى العميل والمبلغ — اللي ظهر: ' + confirms.join(' | '));
const deleteAudit = (savedData()?.auditLogs || []).filter((l: any) => l.action === 'delete' && l.entity === 'return');
assert.strictEqual(deleteAudit.length, 1, 'وفيه سطر تدقيق حذف واحد');
assert.strictEqual(deleteAudit[0].amount, 100, 'بمبلغ المرتجع ١٠٠');

// الشاشة: زرارا تعديل وحذف موجودان، والملغي لسه موسوم
const page = readFileSync(new URL('../../src/pages/CustomerReturns.tsx', import.meta.url), 'utf8');
assert.ok(/deleteReturn\s*\(r\.id\)/.test(page), 'شاشة المرتجعات فيها زرار حذف بينادي deleteReturn');
assert.ok(/openEdit\(r\)/.test(page), 'وشاشة المرتجعات فيها زرار تعديل');
assert.ok(/ملغي — مابيتحسبش/.test(page), 'والصف الملغي لسه بيبان موسوم «ملغي — مابيتحسبش»');

await app.unmount();
console.log('PASS E947: سجل الملغي اتحذف بتأكيد مسمّى وتدقيق ١٠٠ والمخزون ما اتحركش، وزرارا تعديل/حذف في الشاشة');
