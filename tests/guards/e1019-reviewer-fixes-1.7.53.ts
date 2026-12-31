/** E1019 (1.7.53): عيوب المراجع المستقل — استيراد/أرشفة/ساعة/افتتاحي مندوب */
import assert from 'node:assert';
import fs from 'node:fs';
import { setupDom, makeData } from './lib/harness';
process.env.NODE_ENV = 'test'; setupDom({});
const iv: any = await import('../../src/db/importValidation');
const ar: any = await import('../../src/lib/archiveData');
let n = 0; const ok = (v: any, l: string) => { n++; assert.ok(v, l); };
const src = (p: string) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const storage = src('src/db/storage.ts');
const app = src('src/store/AppContext.tsx');

// 1) قسم التسويات ضمن أقسام الاستيراد المحفوظة عند الغياب
const importBlock = storage.slice(storage.indexOf('const IMPORT_SECTIONS'), storage.indexOf('const keptSections'));
ok(importBlock.includes("'customerSettlements'"), 'settlements inside IMPORT_SECTIONS itself (behavior: e1021)');
// زوج كلمة الأرباح/تجزئة الاسترجاع لا ينفصل عند حفظ كلمة الجهاز
ok(storage.includes('delete mergedSettings.profitRecoveryHash'), 'recovery hash pair kept together');

// 2+6+7) تحقق الاستيراد: ملكية الفاتورة، الرقم، التاريخ، المبلغ
const base = (s: any) => makeData({
  customers: [{ id: 'c1', name: 'أ', createdAt: '2026-01-01' }, { id: 'c2', name: 'ب', createdAt: '2026-01-01' }],
  invoices: [{ id: 'i1', number: '7', customerId: 'c1', date: '2026-01-10', total: 1000, items: [] }],
  customerSettlements: [s]
});
const probs = (s: any) => iv.validateImportData(base(s)).filter((p: any) => p.path.startsWith('customerSettlements'));
// ربط غلط في ملف خارجي يُرمَّم (يسقط الربط، المبلغ والعميل كما هما)
// لا يرفض الملف كله — والتحقق بعد الترميم نضيف
const repaired = iv.normalizeImportAliases(base({ id: 's1', customerId: 'c2', amount: 400, date: '2026-01-11', invoiceId: 'i1' }));
ok(!repaired.customerSettlements[0].invoiceId && repaired.customerSettlements[0].amount === 400
  && repaired.__settlementLinksRepaired === 1, 'cross-customer link repaired, amount kept');
ok(iv.validateImportData(repaired).filter((p: any) => p.path.startsWith('customerSettlements')).length === 0,
  'repaired file validates clean');
const renumbered = iv.normalizeImportAliases(base({ id: 's1', customerId: 'c1', amount: 400, date: '2026-01-11', invoiceId: 'i1', invoiceNumber: '999' }));
ok(renumbered.customerSettlements[0].invoiceNumber === '7', 'forged invoiceNumber corrected to real');
const early = iv.normalizeImportAliases(base({ id: 's1', customerId: 'c1', amount: 400, date: '2020-01-01', invoiceId: 'i1' }));
ok(!early.customerSettlements[0].invoiceId, 'pre-invoice settlement link dropped');
ok(probs({ id: 's1', customerId: 'c1', amount: '1,400.00', date: '2026-01-11' }).length === 0,
  'thousands comma accepted like other money');
ok(probs({ id: 's1', customerId: 'c1', amount: 400.005, date: '2026-01-11' }).length > 0,
  'three decimals rejected');
ok(probs({ id: 's1', customerId: 'c1', amount: 400, date: '2026-01-11', invoiceId: 'i1', invoiceNumber: '7' }).length === 0,
  'valid linked settlement passes');
// المتجر يرفض تاريخًا قبل الفاتورة كمان
ok(app.includes('قبل تاريخ الفاتورة') && app.includes('التسوية المرتبطة لازم تكون'), 'store rejects pre-invoice settlement date');

// 3) أرشفة: فاتورة قديمة بتسوية لاحقة مربوطة تفضل، والتسوية لا تتيتم
const data = makeData({
  customers: [{ id: 'c1', name: 'أ', openingBalance: 0, createdAt: '2024-01-01' }],
  invoices: [{ id: 'i1', number: '1', customerId: 'c1', customerName: 'أ', date: '2024-06-01', total: 1000, items: [] }],
  customerSettlements: [{ id: 's1', customerId: 'c1', customerName: 'أ', amount: 400, date: '2026-01-05', invoiceId: 'i1', invoiceNumber: '1', createdAt: '2026-01-05' }]
});
const plan = ar.planArchive(data, '2025-01-01');
ok(plan.remaining.invoices.some((i: any) => i.id === 'i1'), 'invoice with later linked settlement not archived');
ok(plan.remaining.customerSettlements.some((s: any) => s.id === 's1'), 'linked settlement kept with invoice');

// 4) صفحة تعديل الفاتورة تخصم التسويات المرتبطة
const edit = src('src/pages/EditInvoice.tsx');
ok(edit.includes('settledOnInvoice') && edit.includes('data.customerSettlements as any'),
  'edit invoice page counts linked settlements');

// 5) ساعة مستقبلية: سقف يوم في علامة الساعة وبداية الأنكور
ok(storage.includes('prevSeen') && storage.includes('now + DAY_MS'), 'clock mark future capped at one day');
ok(src('src/lib/trialAnchor.ts').includes('inc.firstSeenAt, cap'), 'anchor firstSeenAt future capped');

// 8) افتتاحي المندوب: بوابة متجر + تدقيق تعديل
ok(app.includes('validateRepOpening') && app.includes('تعديل رصيد افتتاحي مندوب'),
  'rep opening balance gated and audited');

console.log(`e1019-reviewer-fixes: ${n} checks PASS`);
