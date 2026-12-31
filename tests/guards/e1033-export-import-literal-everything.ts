/** E1033 (المالك 2026-12-31): التصدير/الاستيراد التلقائي واليدوي وJSON
 * يشمل كل شيء كل كبير وصغير، ولا حرف يضيع — قاعدة اليقين أو التأكد:
 * علامة فريدة في كل قسم وحقل، الأنماط الثلاثة، مسح، استيراد، مقارنة
 * حرفية، استيراد مرتين، غياب قسم مقابل فارغ صراحة، عبث واقتطاع. */
import assert from 'node:assert';
import { setupDom, makeData } from './lib/harness';
process.env.NODE_ENV = 'test';
setupDom({});
const storage: any = await import('../../src/db/storage');
const env: any = await import('../../src/lib/backupEnvelope');
const pw: any = await import('../../src/lib/password');
let n = 0; const ok = (v: any, l: string) => { n++; assert.ok(v, l); };
const eq = (a: any, b: any, l: string) => { n++; assert.strictEqual(a, b, `${l}: ${JSON.stringify(a)} !== ${JSON.stringify(b)}`); };
const now = '2026-12-10T10:00:00.000Z';
const hash = await pw.hashPassword('كلمة-المحل-123');
const MARK = 'علامة-حرفية-٩٨٧٦٥';
const d: any = makeData({
  customers: [{ id: 'c1', name: MARK, phone: '0100', address: 'أ', region: 'ر', notes: MARK, status: 'active', openingBalance: 1000, createdAt: now, updatedAt: now, futureFieldX: MARK }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: MARK, region: '', notes: '', openingBalance: 500, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'كالسيوم', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 1, currentStock: 8, category: 'fertilizer', notes: MARK, createdAt: now, updatedAt: now }],
  invoices: [{ id: 'i1', number: 'INV-1', customerId: 'c1', customerName: MARK, items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 2, unitPrice: 100, total: 200, costAtSale: 60, knownCostTotal: 120, knownQty: 2, costSlices: [{ quantity: 2, unitCost: 60, date: '2026-12-09', receiptId: 'sr1', layerId: 'lay1' }] }], subtotal: 200, discount: 0, total: 200, notes: MARK, date: '2026-12-10', createdAt: now, updatedAt: now }],
  collections: [{ id: 'col1', invoiceId: 'i1', customerId: 'c1', customerName: MARK, amount: 150, date: '2026-12-10', notes: MARK, createdAt: now }],
  customerSettlements: [{ id: 'set1', customerId: 'c1', customerName: MARK, amount: 250, date: '2026-12-10', notes: MARK, createdAt: now }],
  returns: [{ id: 'ret1', invoiceId: 'i1', customerId: 'c1', customerName: MARK, items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 }], total: 100, totalCost: 60, refundAmount: 0, date: '2026-12-11', notes: MARK, createdAt: now }],
  stockReceipts: [{ id: 'sr1', representativeId: 'r1', representativeName: 'مندوب', items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 10, unitCost: 60 }], totalValue: 600, paidAmount: 100, date: '2026-12-09', notes: MARK, createdAt: now }],
  openingStockDocs: [{ id: 'op1', number: 'OPN-1', date: '2026-12-01', createdBy: MARK, status: 'approved', lines: [{ id: 'ol1', productId: 'p1', productName: 'كالسيوم', unit: 'عبوة', quantity: 5, unitCost: 55, costKnown: true }], adjustments: [], notes: MARK, createdAt: now }],
  inventoryLayers: [{ id: 'lay1', productId: 'p1', quantity: 8, unitCost: 60, receiptId: 'sr1', date: '2026-12-09' }],
  representativeReturns: [{ id: 'rr1', representativeId: 'r1', representativeName: 'مندوب', items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 1, unitPrice: 60 }], totalValue: 60, date: '2026-12-11', notes: MARK, createdAt: now }],
  payments: [{ id: 'pay1', receiptId: 'sr1', representativeId: 'r1', representativeName: 'مندوب', amount: 100, date: '2026-12-10', notes: MARK, createdAt: now }],
  expenses: [{ id: 'exp1', category: MARK, amount: 77.25, date: '2026-12-10', notes: MARK, createdAt: now }],
  stockMovements: [{ id: 'mov1', createdAt: now, productId: 'p1', productName: 'كالسيوم', type: 'in', direction: 'in', quantity: 10, reference: 'sr1', date: '2026-12-09', notes: MARK }],
  auditLogs: [{ id: 'a1', action: MARK, entity: 'customer', entityId: 'c1', details: MARK, timestamp: now }],
  trialStart: '2026-11-01T00:00:00.000Z', trialPeriodDays: 30
});
d.settings = { name: MARK, phone: '0123', address: 'شارع', currency: 'ج.م', profitPassword: hash, profitRecoveryHash: 'pbkdf2$recovery-synth', appLockPinHash: 'pbkdf2$pin-synth', inviteCode: MARK, futureSettingX: MARK };
d.license = { activated: false, type: 'trial', machineId: 'SYNTH-1', licenseCode: 'AGRI2.SYNTH.SIG' };
d.futureTopLevelX = MARK;
const ls = (globalThis as any).localStorage;
ls.setItem('darkMode', 'true');
ls.setItem('agri-expense-custom-categories', JSON.stringify([MARK]));
ls.setItem('agri-custom-future-key', MARK);
ls.setItem('agri-plus-invoice-draft-v1', 'DRAFT-TRANSIENT');
eq(storage.saveData(d, { allowEmpty: true }), true, 'seed save');
const seeded = storage.loadData();

// الأنماط الثلاثة على نفس الحمولة
const plain = await storage.exportBackupFile('plain-json');
const encrypted = await storage.exportBackupFile('encrypted', { password: 'كلمة-المحل-123' });
const auto = await storage.exportBackupFile('auto');
const inners: Record<string, any> = {
  plain: JSON.parse(plain),
  encrypted: JSON.parse((await env.decodeBackupEnvelope(encrypted, 'كلمة-المحل-123')).innerJson),
  auto: JSON.parse((await env.decodeBackupEnvelope(auto, 'كلمة-المحل-123')).innerJson)
};
const SECTIONS = ['customers','representatives','products','invoices','collections','customerSettlements','returns','stockReceipts','openingStockDocs','inventoryLayers','representativeReturns','payments','expenses','stockMovements','auditLogs'];
for (const [kind, inner] of Object.entries(inners)) {
  for (const k of SECTIONS) eq(inner[k]?.length, seeded[k]?.length, `${kind} section ${k} count`);
  ok(JSON.stringify(inner).includes(MARK), `${kind} carries mark`);
  eq(inner.settings.profitPassword, hash, `${kind} profit hash`);
  eq(inner.settings.profitRecoveryHash, 'pbkdf2$recovery-synth', `${kind} recovery hash`);
  eq(inner.license.licenseCode, 'AGRI2.SYNTH.SIG', `${kind} license code`);
  eq(inner.deviceState?.rawLocalStorage?.['agri-custom-future-key'], MARK, `${kind} raw local key`);
  ok(!JSON.stringify(inner).includes('DRAFT-TRANSIENT'), `${kind} transient draft excluded (named)`);
  eq(inner.customers[0].futureFieldX, MARK, `${kind} unknown row field`);
  eq(inner.settings.futureSettingX, MARK, `${kind} unknown settings field`);
  eq(inner.futureTopLevelX, MARK, `${kind} unknown top-level field`);
}
// كلمة غلط لا تفك المشفر
let wrong = false; try { await env.decodeBackupEnvelope(encrypted, 'غلط-999'); } catch { wrong = true; }
ok(wrong, 'wrong password rejected');

// مسح ثم استيراد plain، مقارنة، ثم استيراد ثانية بلا ازدواج
ls.clear(); ls.setItem('agri-plus-invoice-draft-v1', 'DRAFT-TRANSIENT');
storage.restoreMemoryCache?.(null);
const res = await storage.importFromJSON(plain);
eq(res.success, true, 'import plain: ' + res.message);
const after = storage.loadData();
for (const k of SECTIONS) eq(after[k]?.length, seeded[k]?.length, `after import ${k}`);
eq(after.customers[0].name, MARK, 'customer mark after import');
eq(after.customerSettlements[0].amount, 250, 'settlement amount');
eq(ls.getItem('agri-custom-future-key'), MARK, 'raw key restored');
eq(ls.getItem('agri-plus-invoice-draft-v1'), 'DRAFT-TRANSIENT', 'draft untouched by import');
const res2 = await storage.importFromJSON(plain);
eq(res2.success, true, 'import twice: ' + res2.message);
eq(storage.loadData().invoices.length, 1, 'no duplication on second import');
eq(storage.loadData().customers.length, 1, 'no customer duplication');

// غياب قسم التسويات يبقيها، وفارغ صراحة يمسحها
const noSet = JSON.parse(plain); delete noSet.customerSettlements; delete noSet.integrityHash;
const r3 = await storage.importFromJSON(JSON.stringify(noSet), { acknowledgeMissing: true, acknowledgeLocks: true });
eq(r3.success, true, 'import absent settlements: ' + r3.message);
eq(storage.loadData().customerSettlements.length, 1, 'absent settlements kept');
const emptySet = JSON.parse(plain); emptySet.customerSettlements = []; delete emptySet.integrityHash;
const r4 = await storage.importFromJSON(JSON.stringify(emptySet), { acknowledgeMissing: true, acknowledgeLocks: true });
eq(r4.success, true, 'import empty settlements: ' + r4.message);
eq(storage.loadData().customerSettlements.length, 0, 'explicit empty settlements clears');

// عبث واقتطاع: رفض بلا تغيير
const beforeTamper = storage.loadData().customers.length;
const tampered = plain.replace(MARK, 'عبث-عبث-عبث');
const r5 = await storage.importFromJSON(tampered);
eq(r5.success, false, 'tampered rejected');
eq(storage.loadData().customers.length, beforeTamper, 'tamper changed nothing');
const r6 = await storage.importFromJSON(plain.slice(0, Math.floor(plain.length / 2)));
eq(r6.success, false, 'truncated rejected');
eq(storage.loadData().customers.length, beforeTamper, 'truncation changed nothing');
// فجوات المحقق العدائي: أرشيف تدقيق 2500، نسخة إنقاذ محلية، ترخيص معلّق،
// حقل deviceState مجهول، سجل أخطاء 250 — كلها ترجع كاملة
ls.setItem('agri-plus-audit-archive', JSON.stringify({ entries: Array.from({length:2500},(_,i)=>({id:'arch'+i,timestamp:now,details:MARK+i})), droppedCount:0, droppedThrough:null, lastDroppedAt:null }));
ls.setItem('agri-plus-recovery-test-1', 'SNAPSHOT-CONTENT-'+MARK);
const plain2 = JSON.parse(await storage.exportBackupFile('plain-json'));
eq(plain2.deviceState.auditArchive.length, 2500, 'audit archive 2500 travels untrimmed');
eq(storage.readAuditArchiveState().entries.length, 2500, 'export did not trim local archive');
ok(plain2.deviceState.localSnapshots?.some((x:any)=>x.content.includes('SNAPSHOT-CONTENT')), 'local snapshot content travels');
plain2.deviceState.futureDeviceFieldX = MARK;
plain2.deviceState.errorLog = Array.from({length:250},(_,i)=>({message:MARK+i}));
delete plain2.rawLocalStorage; delete plain2.deviceState.rawLocalStorage; delete plain2.integrityHash;
plain2.license = { activated:false, type:'trial', machineId:'SYNTH-9', pendingLicenseCode:'PENDING-CODE-X', futureLicenseFieldX: MARK };
ls.clear(); storage.restoreMemoryCache?.(null);
const r7 = await storage.importFromJSON(JSON.stringify(plain2), { acknowledgeMissing:true, acknowledgeLocks:true });
eq(r7.success, true, 'import gap file: ' + r7.message);
eq(storage.readAuditArchiveState().entries.length, 2500, 'audit archive 2500 restored');
eq(ls.getItem('agri-plus-recovery-test-1'), 'SNAPSHOT-CONTENT-'+MARK, 'snapshot content restored');
eq(JSON.parse(ls.getItem('agri-plus-error-log')).length, 250, 'error log 250 restored');
const licAfter:any = storage.loadData().license;
eq(licAfter.pendingLicenseCode, 'PENDING-CODE-X', 'pending license code kept');
eq(licAfter.futureLicenseFieldX, MARK, 'unknown license field kept');
const reExport = JSON.parse(await storage.exportBackupFile('plain-json'));
eq(reExport.deviceState.futureDeviceFieldX, MARK, 'unknown deviceState field re-exports');
console.log(`e1033-export-import-literal-everything: ${n} checks PASS`);
process.exit(0);
