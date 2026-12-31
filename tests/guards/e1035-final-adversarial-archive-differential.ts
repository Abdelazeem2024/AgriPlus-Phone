/**
 * E1035 (مراجعة أخيرة عدائية — قاعدة اليقين أو التأكد): عيوب مقاسة
 * قبل الإصلاح: فاتورة 2022 سددها تحصيل/تسوية 2026 كانت تتأرشف ويختفي
 * كاش الفترة الحالية؛ حفظتان تفاضليتان متزامنتان ترجعان بالأحدث لورا
 * بصمت؛ دمج أرشيف يتيم يعدّي؛ قطع 29 فبراير يتدحرج لـ1 مارس.
 * كل بند هنا سلوكي بأرقام، وقلب أي إصلاح يوقّع الحارس (negative control
 * اتقاس بالمسبار قبل الإصلاح بنفس الأرقام).
 */
import assert from 'node:assert';
let n = 0;
const ok = (v: any, l: string) => { n++; assert.ok(v, l); };
const eq = (a: any, b: any, l: string) => { n++; assert.strictEqual(a, b, `${l}: ${a} !== ${b}`); };
const ar: any = await import('../../src/lib/archiveData');
const st: any = await import('../../src/lib/statement');
const integ: any = await import('../../src/lib/dataIntegrity');

const base = (over: any = {}) => ({
  customers: [{ id: 'c1', name: 'عميل', openingBalance: 0 }],
  invoices: [{ id: 'i1', number: 'N1', customerId: 'c1', date: '2022-01-01', total: 1000, items: [] }],
  collections: [{ id: 'p1', customerId: 'c1', invoiceId: 'i1', amount: 1000, date: '2022-01-02' }],
  returns: [], customerSettlements: [], stockMovements: [], settings: {}, ...over
});
// تحصيل حديث يمنع، وتحصيل قديم يسمح (تحكم سلبي/إيجابي بنفس الرقم)
eq(ar.planPaidInvoiceArchive(base(), '2025-12-31').invoiceIds.length, 1, 'old collection archives');
const recent = base({ collections: [{ id: 'p1', customerId: 'c1', invoiceId: 'i1', amount: 1000, date: '2026-12-30' }] });
eq(ar.planPaidInvoiceArchive(recent, '2025-12-31').invoiceIds.length, 0, 'recent collection blocks archive');
const recentSettle = base({ collections: [], customerSettlements: [{ id: 's1', customerId: 'c1', invoiceId: 'i1', amount: 1000, date: '2026-12-30' }] });
eq(ar.planPaidInvoiceArchive(recentSettle, '2025-12-31').invoiceIds.length, 0, 'recent settlement blocks archive');
const oldSettle = base({ collections: [], customerSettlements: [{ id: 's1', customerId: 'c1', invoiceId: 'i1', amount: 1000, date: '2022-06-01' }] });
const settlePlan = ar.planPaidInvoiceArchive(oldSettle, '2025-12-31');
eq(settlePlan.invoiceIds.length, 1, 'old settlement archives');
eq(st.customerBalance('c1', settlePlan.remaining), 0, 'balance preserved 0');
// قطع 29 فبراير لا يتدحرج
eq(ar.paidInvoiceArchiveCutoff(new Date(2024, 1, 29)), '2021-02-28', 'feb29 cutoff clamped');
// دمج يتيم مرفوض، والسليم يندمج
const plan = ar.planPaidInvoiceArchive(base(), '2025-12-31');
const ghost = JSON.parse(JSON.stringify(plan.archive));
ghost.customers = []; ghost.invoices[0].customerId = 'ghost';
ghost.integrityHash = integ.computeIntegrityHash({ ...ghost, integrityHash: '' });
let orphanRejected = false;
try { ar.mergePaidInvoiceArchive(plan.remaining, ghost); } catch { orphanRejected = true; }
ok(orphanRejected, 'orphan archive merge rejected');
eq(ar.mergePaidInvoiceArchive(plan.remaining, plan.archive).counts.invoices, 1, 'sound archive merges');
// E1038/D4: تسوية مكررة بمعرّف مختلف بتتخطى وتتحسب، والفاتورة تندمج
const dupSettleData = { ...plan.remaining, customerSettlements: [{ id: 'other', customerId: 'c1', invoiceId: 'i1', amount: 1000, date: '2022-06-01' }] };
const dupSettleMerge = ar.mergePaidInvoiceArchive(dupSettleData, settlePlan.archive);
eq(dupSettleMerge.counts.invoices, 1, 'invoice merges despite duplicate settlement');
eq(dupSettleMerge.counts.customerSettlements, 0, 'duplicate settlement not re-added');
eq(dupSettleMerge.rejectedDuplicates, 1, 'duplicate settlement counted');

// ── حفظ تفاضلي متزامن: الأحدث يبقى، والأقدم revision يُرفض ──
const cap: any = await import('../../src/db/capacitorDb');
const { DatabaseSync } = await import('node:sqlite');
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE app_data (id INTEGER PRIMARY KEY CHECK (id = 1),
  json_blob TEXT NOT NULL, updated_at TEXT, write_token TEXT);`);
cap.capacitorDbIo.getConnection = async () => ({
  query: async (sql: string) => ({ values: db.prepare(sql).all() }),
  run: async (sql: string, params: any[]) => {
    if (sql.includes('app_sections') && params[0] === '__meta__' && params[3] === 'tok-old') {
      await new Promise(r => setTimeout(r, 60));
    }
    const r = db.prepare(sql).run(...params);
    return { changes: { changes: r.changes } };
  },
  execute: async (sql: string) => { db.exec(sql); }
});
const payload = (tok: string, rev: number, total: number) => ({
  customers: [{ id: 'c1', name: 'x', openingBalance: 0 }],
  invoices: [{ id: 'i1', customerId: 'c1', total, date: '2026-01-01', items: [] }],
  collections: [], returns: [], customerSettlements: [], expenses: [], settings: {},
  savedAt: new Date(Date.now() + rev * 1000).toISOString(), writeToken: tok, revision: rev
});
await cap.saveToCapacitorData(payload('tok-base', 1, 100), { allowStaleWrite: true });
const pOld = cap.saveToCapacitorData(payload('tok-old', 2, 200));
await new Promise(r => setTimeout(r, 10));
const pNew = cap.saveToCapacitorData(payload('tok-new', 3, 300));
await Promise.all([pOld, pNew]);
const loaded = JSON.parse(await cap.loadFromCapacitor());
eq(loaded.writeToken, 'tok-new', 'newest save survives concurrency');
eq(loaded.invoices[0].total, 300, 'newest invoice total on disk');
let staleRejected = false;
try { await cap.saveToCapacitorData(payload('tok-stale', 2, 999)); } catch { staleRejected = true; }
ok(staleRejected, 'stale revision payload refused');
eq(JSON.parse(await cap.loadFromCapacitor()).invoices[0].total, 300, 'stale refusal changed nothing');
// استبدال متعمّد بـrevision أقل ينجح والحفظة العادية بعده تشتغل
await cap.saveToCapacitorData(payload('tok-import', 1, 50), { allowStaleWrite: true });
await cap.saveToCapacitorData(payload('tok-after', 2, 60));
eq(JSON.parse(await cap.loadFromCapacitor()).invoices[0].total, 60, 'save after deliberate import works');

console.log(`e1035-final-adversarial-archive-differential: ${n} checks PASS`);
process.exit(0);
