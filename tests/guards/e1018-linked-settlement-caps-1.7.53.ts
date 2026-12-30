/** E1018 (1.7.53): سقوف التسوية المرتبطة من المصدر الواحد.
 * فاتورة 1000 + تسوية مرتبطة 250 ⇒ متبقي 750 في كل سطح وسقف:
 * تحصيل مربوط و«مسدد الآن» سقفهما 750 لا 1000، وربط تسوية بفاتورة
 * مسددة بالكامل مرفوض بالاسم، وقائمة اختيار الفاتورة من الفهرس. */
import assert from 'node:assert';
import fs from 'node:fs';
import { setupDom } from './lib/harness';
process.env.NODE_ENV = 'test'; setupDom({});
const ip: any = await import('../../src/lib/invoicePayments');
let n = 0; const ok = (v: any, l: string) => { n++; assert.ok(v, l); };
const eq = (a: any, b: number, l: string) => { n++; assert.ok(Math.abs(Number(a) - b) < 0.0005, `${l}: ${a} != ${b}`); };
const src = (p: string) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

const inv = { id: 'i1', number: '7', customerId: 'c1', total: 1000, paid: 0, date: '2026-01-01', items: [] };
const linked = [{ id: 's1', customerId: 'c1', amount: 250, invoiceId: 'i1', date: '2026-01-03' }];
eq(ip.invoiceRemaining(inv, [], [], linked), 750, 'remaining 1000-250 settlement=750');
eq(ip.invoiceOverpaid(inv, [{ id: 'x', invoiceId: 'i1', amount: 1000 }], [], linked), 250,
  'collecting 1000 over linked settlement overpays 250 — cap must stop it');
eq(ip.invoiceRemaining(inv, [{ id: 'x', invoiceId: 'i1', amount: 750 }], [], linked), 0,
  'collecting exactly 750 closes invoice');

const app = src('src/store/AppContext.tsx');
// سقف التحصيل المربوط من invoiceRemaining شاملًا التسويات، لا حساب يدوي
ok(app.includes('const remaining = invoiceRemaining(inv, dataRef.current.collections'),
  'linked collection cap from single source incl settlements');
ok(!app.includes('Number(inv.total || 0) - returnedTotal - paidSoFar'),
  'manual cap without settlements gone');
// «مسدد الآن» يخصم التسويات المرتبطة من السقف والمتبقي الراجع
ok(app.includes('settledTotal') && app.includes('total - returnedTotal - settledTotal - already'),
  'paidNow room subtracts linked settlements');
// سقف ربط التسوية بمتبقي فاتورتها مع رفض مسمى وتوجيه لفك الربط
ok(app.includes('أكبر من متبقي الفاتورة') && app.includes('سيب الربط فاضي'),
  'linked settlement capped at invoice remaining, named rejection');
// حفظ/تعديل/حذف التسوية يزامن حقل remaining للفاتورة المتأثرة
ok((app.match(/settlementsOverride/g) || []).length >= 2, 'sync accepts settlements override');
ok((app.match(/nextSettlements/g) || []).length >= 6, 'settlement add/update/delete sync invoice remaining');
// قائمة اختيار فاتورة التسوية من الفهرس لا الحقل المخزن
const cust = src('src/pages/Customers.tsx');
ok(cust.includes('payIndex.remaining(i as any)'), 'settlement picker remaining from payment index');
ok(!cust.includes('(i as any).remaining'), 'stale stored remaining not shown in picker');

console.log(`e1018-linked-settlement-caps: ${n} checks PASS`);
