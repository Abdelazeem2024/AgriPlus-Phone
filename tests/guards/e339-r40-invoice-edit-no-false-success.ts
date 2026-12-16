/**
 * E339 (r40 / A-05): تعديل فاتورة مايقولش «تم» وهو ماعملش حاجة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, status: 'active', createdAt: now, updatedAt: now };
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({ customers: [cust], products: [prod] })) } });
const g = globalThis as any; g.window.confirm = () => true;
const alerts: string[] = []; g.window.alert = (m: string) => alerts.push(String(m));
const app = await renderApp(); const store: any = app.ctx();

const payload = { customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }], subtotal: 200, discount: 0, total: 200, notes: '' };
await app.act(async () => { store.addInvoice(payload as any, 100, {}); });
const inv: any = (savedData() as any).invoices[0];
assert.strictEqual(Number(inv.total), 200, 'الفاتورة 200 والمسدد 100');

let ok: any;
await app.act(async () => { ok = store.updateInvoice(inv.id, { total: 50 } as any); });
const after: any = (savedData() as any).invoices[0];
assert.strictEqual(ok, false, `الرفض لازم يرجّع false — رجّع ${ok}`);
assert.strictEqual(Number(after.total), 200, `والإجمالي مايتغيّرش — طلع ${after.total}`);
assert.ok(alerts.some(a => /بيتحسب من البنود/.test(a)), 'ورسالة بتشرح إن الإجمالي من البنود: ' + JSON.stringify(alerts.slice(-2)));

await app.act(async () => { ok = store.updateInvoice(inv.id, { discount: 30 } as any); });
const after2: any = (savedData() as any).invoices[0];
assert.strictEqual(Number(after2.total), 170, `خصم 30 ⇒ 170 — طلع ${after2.total}`);
await app.unmount();
console.log('PASS E339: تعديل فاتورة مرفوض بيرجّع false برسالة، والتعديل المشروع بيمشي');
