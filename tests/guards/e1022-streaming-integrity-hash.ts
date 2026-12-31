/** E1022: بصمة متدفقة بلا نسخة كاملة — مطابقة حرفية للصيغة القانونية القديمة. */
import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
const di: any = await import('../../src/lib/dataIntegrity');
let n = 0; const ok = (v: any, l: string) => { n++; assert.ok(v, l); };
const cases: any[] = [
  { b: 1, a: [1, undefined, NaN, Infinity, '😀', { savedAt: 'x', integrityHash: 'y', z: undefined, a: 2 }] },
  { name: 'كالسيوم 😀', amount: 100.25, nested: { savedAt: 1, keep: true } },
  [undefined, () => 1, Symbol('x'), null, 'نص'],
  { d: new Date('2026-12-30T00:00:00.000Z') },
  '😀'.repeat(40000),
  { big: 'x'.repeat(200000), emoji: '😀'.repeat(30000) },
  // كل أقسام البيانات صراحةً — إخراج أي قسم من البصمة يجب أن يكسر الحارس
  // حتى لو غاب ملف BigSim (ضبط سلبي قاعدة اليقين أو التأكد 2026-12-30)
  { customers: [{ id: 'c1' }], representatives: [{ id: 'r1' }], products: [{ id: 'p1' }],
    invoices: [{ id: 'i1', total: 1000 }], collections: [{ id: 'k1', amount: 100 }],
    returns: [{ id: 't1', total: 50 }], stockReceipts: [{ id: 's1' }],
    representativeReturns: [{ id: 'rr1' }], payments: [{ id: 'pay1', amount: 70 }],
    stockMovements: [{ id: 'm1' }], openingStockDocs: [{ id: 'o1' }],
    inventoryLayers: [{ id: 'l1', quantity: 10, unitCost: 60 }],
    auditLogs: [{ id: 'a1' }], expenses: [{ id: 'x1', amount: 50 }],
    customerSettlements: [{ id: 'cs1', amount: 250 }] }
];
for (const c of cases) {
  const expected = crypto.createHash('sha256').update(di.canonicalJson(c), 'utf8').digest('hex');
  ok(di.computeIntegrityHash(c) === expected, 'streaming hash identical');
  ok(di.sha256Hex(di.canonicalJson(c)) === expected, 'sha256Hex identical');
}
// legacy CESU-8 مستقل
const legacyBytes = (s: string) => { const b: number[] = []; for (let i=0;i<s.length;i++){const c=s.charCodeAt(i); if(c<128)b.push(c); else if(c<2048)b.push(0xc0|(c>>6),0x80|(c&63)); else b.push(0xe0|(c>>12),0x80|((c>>6)&63),0x80|(c&63));} return Buffer.from(b); };
const emoji = { name: '😀'.repeat(30000) };
const legacyExpected = crypto.createHash('sha256').update(legacyBytes(di.canonicalJson(emoji))).digest('hex');
ok(di.sha256HexLegacy(di.canonicalJson(emoji)) === legacyExpected, 'legacy identical');
ok(di.verifyIntegrity({ ...emoji, integrityHash: legacyExpected }) === 'ok', 'legacy verify ok');
ok(di.verifyIntegrity({ ...emoji, integrityHash: di.computeIntegrityHash(emoji) }) === 'ok', 'new verify ok');
ok(di.verifyIntegrity({ ...emoji, integrityHash: '0'.repeat(64) }) === 'tampered', 'tampered still detected');
// BigSim إن وُجد: نفس البصمة وقياس زمني مطبوع
const bigPath = new URL('../../../../user/files/AgriPlus-BigSim-Import-20009-9b28c3c6.json', import.meta.url);
if (fs.existsSync(bigPath)) {
  const data = JSON.parse(fs.readFileSync(bigPath, 'utf8'));
  const t0 = Date.now(); const h = di.computeIntegrityHash(data); const ms = Date.now() - t0;
  const expected = crypto.createHash('sha256').update(di.canonicalJson(data), 'utf8').digest('hex');
  ok(h === expected, 'BigSim hash identical ' + h.slice(0, 12));
  console.log(`BigSim streaming hash ${ms}ms ${h.slice(0, 16)}`);
}
console.log(`e1022-streaming-integrity-hash: ${n} checks PASS`);
