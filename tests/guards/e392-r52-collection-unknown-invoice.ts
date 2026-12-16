/**
 * E392 (r52 / AGP-101ب): تحصيل بمرجع فاتورة مش موجود.
 * المقاس على r51: تحصيل ٥٠ بمرجع فاتورة مش موجود اتحفظ بـ invoiceId شارد.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }]
})) } });
const W = () => (globalThis as any).window;
const alerts: string[] = [];
W().alert = (m: string) => { alerts.push(String(m)); };
W().confirm = () => true;
const app = await renderApp();
const ctx: any = app.ctx();

let ok: any = 'not-called';
await app.act(async () => {
  ok = ctx.addCollection({ customerId: 'c1', customerName: 'عميل', invoiceId: 'inv-ghost', amount: 50, date: '2026-12-11' } as any);
  await new Promise(r => setTimeout(r, 30));
});
assert.strictEqual(ok, false, `تحصيل بفاتورة مش موجودة مرفوض — طلع ${JSON.stringify(ok)}`);
assert.ok(alerts.length > 0, 'ورسالة بتقول السبب: ' + alerts.join(' | '));
assert.strictEqual((savedData()?.collections || []).length, 0, 'ومفيش تحصيل اتحفظ بمرجع شارد');

// تحكّم إيجابي: دفعة مقدمة (asAdvance) بحساب العميل بتمشي
alerts.length = 0;
await app.act(async () => {
  ok = ctx.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 50, date: '2026-12-11' } as any, { asAdvance: true });
  await new Promise(r => setTimeout(r, 30));
});
assert.strictEqual(ok, true, `دفعة مقدمة ٥٠ بلا فاتورة لازم تنجح — طلع ${JSON.stringify(ok)} / ${alerts.join(' | ')}`);
console.log('PASS e392: تحصيل بفاتورة مش موجودة مرفوض، والدفعة المقدمة بتمشي');
