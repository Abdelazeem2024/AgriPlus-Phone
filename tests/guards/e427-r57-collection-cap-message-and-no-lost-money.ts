/**
 * E427 (AGP-193 · A#4 · P-020): سقف التحصيل «على الفواتير» كان بيقول رقم غلط،
 * ومحاولة توسيعه بتضيّع فلوس.
 *
 * المقاس على r56: عميل رصيده الافتتاحي ٥٠٠ وعليه فواتير ٣٠٠ (مديونيته ٨٠٠)
 * ⇒ تحصيل ٨٠٠ بيترفض برسالة **«إجمالي المديونية على العميل (300)»** — رقم
 * بيخالف كشف العميل نفسه، فالمستخدم يفتكر إنه سدّد كل حاجة.
 *
 * والقاعدة اللي الحارس بيحميها: **ممنوع يترفض/يتقبل تحصيل ويضيع جزء منه**.
 * (جرّبت أوسّع السقف للمديونية الكلية: ٨٠٠ اتقبل واتكتب ٣٠٠ ⇒ ٥٠٠ اختفت.)
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
const cust = { id: 'c1', name: 'أحمد', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 500, createdAt: now, updatedAt: now };
const prod = { id: 'p1', name: 'يوريا', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'شيكارة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'fertilizer', notes: '', createdAt: now, updatedAt: now };
const inv = (id: string, amt: number) => ({ id, number: 'INV-' + id, customerId: 'c1', customerName: 'أحمد', date: '2026-12-01', createdAt: now, updatedAt: now, status: 'active', discount: 0, subtotal: amt, total: amt, paid: 0, remaining: amt, items: [{ id: 'l' + id, productId: 'p1', productName: 'يوريا', unit: 'شيكارة', quantity: amt / 100, unitPrice: 100, total: amt }] });

const alerts: string[] = [];
const cust2 = { ...cust, id: 'c2', name: 'عميل تاني', openingBalance: 500 };
const invC2 = { ...inv('c', 300), id: 'c3', number: 'INV-c3', customerId: 'c2', customerName: 'عميل تاني' };
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({ customers: [cust, cust2], products: [prod], invoices: [inv('a', 100), inv('b', 200), invC2] })) } });
(globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
(globalThis as any).window.confirm = () => true;

const app = await renderApp();

// ── ١) فوق المديونية الحقيقية: ٩٠٠ على (افتتاحي ٥٠٠ + فواتير ٣٠٠) مرفوض ──
let over: any;
await app.act(async () => { over = app.ctx().addCollection({ customerId: 'c2', amount: 900, date: '2026-12-05' } as any); await new Promise(r => setTimeout(r, 40)); });
assert.strictEqual(over, false, 'تحصيل أكبر من المديونية الحقيقية مرفوض');
const msg1 = alerts[alerts.length - 1] || '';
assert.ok(msg1.includes('800'), 'والرسالة بتقول المديونية الصح (800) مش ٣٠٠: ' + msg1);

// ── ٢) ٨٠٠ = افتتاحي ٥٠٠ + فواتير ٣٠٠: مقبول، ومفيش مليم بيضيع ──
let big: any;
await app.act(async () => { big = app.ctx().addCollection({ customerId: 'c1', amount: 800, date: '2026-12-05' } as any); await new Promise(r => setTimeout(r, 40)); });
assert.strictEqual(big, true, 'تحصيل ٨٠٠ على مديونية ٨٠٠ (افتتاحي + فواتير) لازم ينجح — رجع ' + String(big));
const saved: any = savedData() || {};
const rows: any[] = saved.collections || [];
const sum1 = Math.round(rows.reduce((s2, c2r) => s2 + Number(c2r.amount || 0), 0) * 100) / 100;
assert.strictEqual(sum1, 800, `مجموع الصفوف = ٨٠٠ (مفيش جزء بيضيع) — طلع ${sum1}: ` + JSON.stringify(rows.map((r: any) => ({ a: r.amount, inv: r.invoiceId || '—' }))));
const openingRow = rows.find((r: any) => !r.invoiceId);
assert.ok(openingRow, 'الافتتاحي اتسدد بصف حقيقي (بلا فاتورة): ' + JSON.stringify(rows.map((r: any) => ({ a: r.amount, inv: r.invoiceId || '—' }))));
assert.strictEqual(Math.round(Number(openingRow.amount) * 100) / 100, 500, 'ومنها ٥٠٠ على الرصيد الافتتاحي');
const invSum = Math.round(rows.filter((r: any) => r.invoiceId).reduce((s2, r) => s2 + Number(r.amount || 0), 0) * 100) / 100;
assert.strictEqual(invSum, 300, 'و٣٠٠ على الفواتير: ' + invSum);
const invAfter = (saved.invoices || []).find((x: any) => x.id === 'a');
assert.strictEqual(Number(invAfter.remaining), 0, 'والفاتورة الأولى اتقفلت');

await app.unmount();
console.log('PASS e427: سقف التحصيل بيقول المديونية الحقيقية، ومفيش مليم بيضيع في التوزيع');
