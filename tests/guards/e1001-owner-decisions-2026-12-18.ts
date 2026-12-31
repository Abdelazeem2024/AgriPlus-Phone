/** E1001: قرارات المالك السبعة ١٨ ديسمبر ٢٠٢٦ — M-035/M-046/M-005/M-007/M-053/M-056/M-070. */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, renderApp, makeData, STORAGE_KEY, savedData } from './lib/harness';
const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
setupDom({});
const W = () => (globalThis as any);
let confirmAnswer = true;
const confirms: string[] = [];
W().window.alert = () => {};
W().window.confirm = (m: string) => { confirms.push(String(m)); return confirmAnswer; };
let checks = 0;
const eq = (a: any, b: any, msg: string) => { checks++; assert.strictEqual(a, b, `${msg}: ${a} ≠ ${b}`); };
const ok = (c: any, msg: string) => { checks++; assert.ok(c, msg); };

const prod = (id: string, salePrice: number) => ({ id, name: id, tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 0, salePrice, minStock: 0, currentStock: 0, category: 'x', notes: '', createdAt: '2026-02-01', updatedAt: '2026-02-01' });
const seed = makeData({
  customers: [{ id: 'c1', name: 'أحمد', phone: '0100', address: '', region: '', notes: '', status: 'active', openingBalance: 0, openingBalanceDate: '2026-02-01', createdAt: '2026-02-01', updatedAt: '2026-02-01' }],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '0111', company: '', region: '', notes: '', active: true, createdAt: '2026-02-01', updatedAt: '2026-02-01' }],
  products: [prod('pA', 70), prod('pB', 45)],
  settings: { name: 'محل', phone: '0100', address: '', currency: 'ج.م', profitPassword: '' },
  trialStart: new Date().toISOString(), savedAt: new Date().toISOString(), revision: 5, writeToken: 'seed'
});
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
const app = await renderApp();
const ctx: any = app.ctx();
const data = () => savedData();
const act = async (fn: () => any) => { let r: any; await app.act(async () => { r = fn(); }); return r; };
const repLib: any = await import('../../src/lib/repBalance');

// M-005: استلام 10@40=400 مدفوع 500 ⇒ تأكيد صريح، قبول موثّق، رصيد دائن −100
eq(await act(() => ctx.addStockReceipt({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-02-01', items: [{ productId: 'pA', productName: 'pA', quantity: 10, unitCost: 40 }], paidAmount: 500 })), true, 'M-005 قبول الاستلام المدفوع زيادة');
ok(confirms.some(m => m.includes('رصيد دائن للمورد')), 'M-005 تأكيد واضح قبل القبول');
const rec = data().stockReceipts[0];
eq(rec.totalValue, 400, 'إجمالي الاستلام'); eq(rec.paidAmount, 500, 'المدفوع كامل بلا قص');
eq(rec.overpaidGap, 100, 'الفرق مسجل'); ok(String(rec.overpaidNote).includes('رصيد دائن'), 'ملاحظة الفرق');
eq(repLib.repBalance(data(), 'rep1').balance, -100, 'رصيد المندوب دائن 100 (400−500)');
eq(repLib.repBalance(data(), 'rep1').overpaid, 100, 'دفعة زيادة في الرصيد');
ok((data().auditLogs || []).some((a: any) => String(a.details || a.note || '').includes('فرق دفع زيادة 100')), 'تدقيق فرق الدفع');
// رفض التأكيد ⇒ لا استلام
confirmAnswer = false;
eq(await act(() => ctx.addStockReceipt({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-02-02', items: [{ productId: 'pA', productName: 'pA', quantity: 1, unitCost: 40 }], paidAmount: 100 })), false, 'M-005 رفض التأكيد يلغي');
eq(data().stockReceipts.length, 1, 'لا استلام بعد الرفض');
confirmAnswer = true;

// M-007: بيع 12 من مخزون 10 ⇒ 10 معروفة + 2 مجهولة؛ مرتجع 1 يتخصص للمجهول أولًا
eq(await act(() => ctx.addInvoice({ customerId: 'c1', customerName: 'أحمد', date: '2026-02-03', items: [{ productId: 'pA', productName: 'pA', quantity: 12, unitPrice: 70, total: 840 }], subtotal: 840, discount: 0, total: 840, notes: '' }, 0, { requestId: 'e1001-inv1' })), true, 'بيع متجاوز المخزون');
eq(data().products.find((p: any) => p.id === 'pA').currentStock, -2, 'المخزون −2');
const inv = data().invoices[0];
eq(await act(() => ctx.addReturn({ customerId: 'c1', customerName: 'أحمد', invoiceId: inv.id, date: '2026-02-04', items: [{ productId: 'pA', productName: 'pA', quantity: 1, unitPrice: 70, total: 70, lineIndex: 0 }], total: 70, refundAmount: 0, notes: '' }, { requestId: 'e1001-ret1' })), true, 'مرتجع وحدة');
const ret = data().returns[0];
eq(ret.items[0].costShortfallQty, 1, 'M-007 المرتجع الأول مجهول التكلفة');
ok(!(Number(ret.items[0].knownQty) > 0), 'M-007 لا جزء معروف في المرتجع الأول');
eq(data().products.find((p: any) => p.id === 'pA').currentStock, -1, 'المخزون −1 بعد المرتجع');
eq((data().inventoryLayers || []).filter((l: any) => l.productId === 'pA').reduce((s: number, l: any) => s + l.quantity, 0), 0, 'الطبقات صفر متسقة مع رصيد سالب');
// مرتجع ثانٍ مجهول، ثالث معروف @40
eq(await act(() => ctx.addReturn({ customerId: 'c1', customerName: 'أحمد', invoiceId: inv.id, date: '2026-02-04', items: [{ productId: 'pA', productName: 'pA', quantity: 1, unitPrice: 70, total: 70, lineIndex: 0 }], total: 70, refundAmount: 0, notes: '' }, { requestId: 'e1001-ret2' })), true, 'مرتجع ثانٍ');
eq(data().returns[1].items[0].costShortfallQty, 1, 'الثاني مجهول كمان');
eq(await act(() => ctx.addReturn({ customerId: 'c1', customerName: 'أحمد', invoiceId: inv.id, date: '2026-02-04', items: [{ productId: 'pA', productName: 'pA', quantity: 1, unitPrice: 70, total: 70, lineIndex: 0 }], total: 70, refundAmount: 0, notes: '' }, { requestId: 'e1001-ret3' })), true, 'مرتجع ثالث');
eq(data().returns[2].items[0].knownQty, 1, 'الثالث معروف بعد استنفاد المجهول');
eq(data().returns[2].items[0].knownCostTotal, 40, 'تكلفة الثالث 40');

// M-035/M-046/M-053/M-070: تحقق بنيوي من الضمانات والسياسات
const appCtx = read('src/store/AppContext.tsx');
ok(appCtx.includes("confirmWord !== 'حذف'") && appCtx.includes("writeSafetyBackup('pre-wipe'"), 'M-035 كلمة حذف + نسخة قبل المسح شرط');
ok(appCtx.includes('verifyPassword(password'), 'M-035 كلمة سر الأرباح');
const mobileExport = read('src/lib/mobileExport.ts');
ok(mobileExport.includes('encodeBackupEnvelopeParts') && mobileExport.includes("kind: plain ? 'plain' : 'auto'"), 'Band B/U-06 اليومية شاملة مشفرة بكلمة سر البرنامج (وعادية معلنة بلا كلمة — قرار المالك 2026-12-31)');
const storage = read('src/db/storage.ts');
ok(storage.includes('buildCompleteBackup'), 'M-046 التصدير اليدوي شامل');
ok(appCtx.includes('M-053') && appCtx.includes('appConfirm(transferGate.message'), 'M-053 تبنّي بتأكيد صريح');
const manifest = read('android/app/src/main/AndroidManifest.xml');
ok(manifest.includes('READ_EXTERNAL_STORAGE" android:maxSdkVersion="29"'), 'M-070 قراءة مقيدة ≤10');
ok(manifest.includes('WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29"'), 'M-070 كتابة مقيدة ≤10');
ok(manifest.includes('MANAGE_EXTERNAL_STORAGE" tools:node="remove"'), 'M-070 لا إدارة تخزين واسعة');
// M-056 في e995 (تصدير مفتوح بعد الانتهاء) + زر الإعدادات
const settings = read('src/pages/Settings.tsx');
ok(!settings.includes('التصدير مقفول'), 'M-056 لا قفل تصدير في الإعدادات');

console.log(`E1001 PASS (${checks} checks)`);
