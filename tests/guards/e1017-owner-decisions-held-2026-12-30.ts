/** E1017 قرارات المالك 2026-12-30 (محتجزة، بلا إصدار) */
import assert from 'node:assert';
import fs from 'node:fs';
import { setupDom, makeData } from './lib/harness';
process.env.NODE_ENV = 'test'; setupDom({});
const ip: any = await import('../../src/lib/invoicePayments');
const st: any = await import('../../src/lib/statement');
const iv: any = await import('../../src/db/importValidation');
const pr: any = await import('../../src/lib/profitRecovery');
let n = 0; const ok = (v: any, l: string) => { n++; assert.ok(v, l); };
const eq = (a: any, b: number, l: string) => { n++; assert.ok(Math.abs(Number(a) - b) < 0.0005, `${l}: ${a} != ${b}`); };
const src = (p: string) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// 1) دفعتان متساويتان عادي: مدفوع قديم 600 + تحصيل 600 = 1200، لا حذف
const inv1 = { id: 'i1', customerId: 'c1', total: 2000, paid: 600, date: '2026-01-01', items: [] };
const cols = [{ id: 'col1', invoiceId: 'i1', customerId: 'c1', amount: 600, date: '2026-01-02' }];
eq(ip.invoicePaidTotal(inv1, cols), 1200, 'equal payments both count');
eq(ip.invoiceRemaining(inv1, cols, []), 800, 'remaining after two equal payments');
// مرآة موثقة «مسدد الآن» ليست دفعة ثانية
eq(ip.invoicePaidTotal(inv1, [{ ...cols[0], source: 'paidNow' }]), 600, 'documented mirror counted once');

// 2) مسح الكل: كلمة المرور تتحقق قبل كلمة التأكيد وقبل أي حذف
const app = src('src/store/AppContext.tsx');
const wipe = app.slice(app.indexOf('const clearAllData'));
ok(wipe.indexOf('verifyPassword(password') > -1
  && wipe.indexOf('verifyPassword(password') < wipe.indexOf("confirmWord !== 'حذف'")
  && wipe.indexOf("confirmWord !== 'حذف'") < wipe.indexOf("writeSafetyBackup('pre-wipe'"),
  'wipe: password first, then confirm word, then backup/delete');

// 3+6) رصيد سالب عادي + تسوية فوق الرصيد: تحذير مسمى بالرقمين واستمرار
ok(app.includes('تسوية أكبر من رصيد العميل') && app.includes('رصيد دائن'), 'over-balance named warning');
const cust = { id: 'c1', name: 'عميل', openingBalance: 1000, createdAt: '2026-01-01' };
const dataNeg = makeData({ customers: [cust], customerSettlements: [
  { id: 's1', customerId: 'c1', customerName: 'عميل', amount: 1250, date: '2026-01-03', notes: '', createdAt: '2026-01-03' }] });
eq(st.customerBalance('c1', dataNeg), -250, 'negative balance allowed: 1000-1250=-250');

// 4) تسوية مستقبلية: requireDate تحذير + تأكيد استمرار في مسار التسوية
ok(app.includes("requireDate(input.date, 'التسوية')") && app.includes('التاريخ في المستقبل'),
  'future settlement warning+continue via requireDate');

// 5) ربط التسوية بفاتورة اختياري: مربوطة تخصم المتبقي، بلا ربط لا تلمسه
const inv2 = { id: 'i2', number: '7', customerId: 'c1', total: 1000, paid: 0, date: '2026-01-01', items: [] };
const linked = [{ id: 's2', customerId: 'c1', amount: 250, invoiceId: 'i2', invoiceNumber: '7', date: '2026-01-03' }];
eq(ip.invoiceRemaining(inv2, [], [], linked), 750, 'linked settlement: remaining 1000-250=750');
eq(ip.invoiceRemaining(inv2, [], [], [{ id: 's3', customerId: 'c1', amount: 250, date: '2026-01-03' }]), 1000,
  'unlinked settlement leaves invoice remaining');
eq(ip.invoicePaidTotal(inv2, []), 0, 'settlement is not cash paid');
const dataLinked = makeData({ customers: [cust], invoices: [{ ...inv2, customerName: 'عميل' }],
  customerSettlements: [{ ...linked[0], customerName: 'عميل', notes: '', createdAt: '2026-01-03' }] });
eq(st.customerBalance('c1', dataLinked), 1750, 'balance: 1000 opening + 1000 invoice - 250 settlement');
ok(st.buildCustomerStatement(cust, dataLinked).rows.some((r: any) => r.kind === 'settlement' && r.desc.includes('فاتورة 7')),
  'statement names linked invoice');
ok(src('src/pages/Customers.tsx').includes('ربط بفاتورة (اختياري)'), 'optional link in UI');
ok(app.includes('relatedSettlements'), 'invoice delete blocked by linked settlement');
ok(iv.validateImportData(makeData({ customers: [{ id: 'c1', name: 'ع', createdAt: '2026-01-01' }],
  customerSettlements: [{ id: 's9', customerId: 'c1', amount: 10, date: '2026-01-01', invoiceId: 'ghost' }] }))
  .some((p: any) => p.path.startsWith('customerSettlements')), 'orphan linked settlement rejected on import');

// 7) كود المطور اليومي مستمر دائمًا: ثابت + يوم+شهر+5، بلا انتهاء
eq(Number(pr.developerDailySuffix(new Date(2026, 11, 30))), 47, '30+12+5=47');
ok(pr.developerCodeFor('X', new Date(2026, 11, 30)) === 'X47', 'fixed part + daily suffix, no dash/check');
ok(!/expir|انتهاء|validUntil/i.test(src('src/lib/profitRecovery.ts').split('developerCodeFor')[1]?.slice(0, 400) || ''),
  'no expiry on developer code');

console.log(`e1017 owner decisions: ${n} checks PASS`);
