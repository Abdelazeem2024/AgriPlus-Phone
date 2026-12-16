/**
 * E107: حذف مندوب عليه مستندات بيسيبها بلا صاحب.
 *
 * deleteRepresentative كان سطر فلتر واحد، زي حذف الصنف والعميل بالظبط:
 * استلاماته ودفعاته ومرتجعاته تفضل في البرنامج بلا صاحب، ورصيده يختفي.
 *
 * الحارس ده: مندوب عليه استلام ودفعة مايتحذفش والرسالة بتسمّي المستندات،
 * والإيقاف بيشتغل، والمندوب النضيف بيتحذف بتأكيد.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const rep = (id: string, name: string) => ({ id, name, phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now });
const seeded = makeData({
  representatives: [rep('r1', 'مندوب عليه مستندات'), rep('r2', 'مندوب نضيف')],
  stockReceipts: [{ id: 's1', representativeId: 'r1', representativeName: 'مندوب عليه مستندات', items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 5 }], totalValue: 50, paidAmount: 0, date: '2026-12-01', notes: '', createdAt: now }],
  payments: [{ id: 'pay1', representativeId: 'r1', representativeName: 'مندوب عليه مستندات', amount: 30, date: '2026-12-02', notes: '', createdAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const alerts: string[] = [];
const confirms: string[] = [];
(globalThis as any).window.alert = (m: string) => alerts.push(String(m));
(globalThis as any).window.confirm = (m: string) => { confirms.push(String(m)); return true; };
const app = await renderApp();

let res: any;
await app.act(async () => { res = app.ctx().deleteRepresentative('r1'); });
assert.strictEqual(res, false, 'حذف مندوب عليه مستندات مرفوض');
assert.ok(savedData().representatives.some((r: any) => r.id === 'r1'), 'والمندوب لسه موجود');
const msg = alerts.join('\n');
assert.match(msg, /مش ممكن حذف/, 'رسالة رفض: ' + msg);
assert.match(msg, /استلام/, 'وفيها الاستلام: ' + msg);
assert.match(msg, /دفعة/, 'وفيها الدفعة: ' + msg);
assert.match(msg, /أوقف/, 'وبتقترح الإيقاف: ' + msg);
assert.strictEqual(confirms.length, 0, 'ومافيش تأكيد اتعرض');

await app.act(async () => { app.ctx().setRepresentativeActive('r1', false); });
assert.strictEqual(savedData().representatives.find((r: any) => r.id === 'r1').active, false, 'المندوب اتوقف');
assert.strictEqual(savedData().stockReceipts.length, 1, 'واستلاماته زي ما هي');
assert.strictEqual(savedData().payments.length, 1, 'ودفعاته زي ما هي');

alerts.length = 0; confirms.length = 0;
let clean: any;
await app.act(async () => { clean = app.ctx().deleteRepresentative('r2'); });
assert.strictEqual(clean, true, 'المندوب النضيف بيتحذف');
assert.strictEqual(confirms.length, 1, 'بتأكيد واحد');

await app.unmount();
console.log('PASS E107: حذف مندوب عليه مستندات مرفوض برسالة بتسمّيها، والإيقاف بديل، والنضيف بيتحذف بتأكيد');
