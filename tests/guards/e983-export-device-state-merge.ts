/** E983 (EXP-01/U-079/U-014/U-017): التصدير الشامل بيحمل كل حرف (كود
 *  التفعيل وتصحيحات التكلفة وحالة الجهاز الجديدة)، والنسخة الداخلية
 *  بتجرّد الأسرار وتبقي شاهد النقل، والاستيراد بيدمج بالأشد بس. */
import assert from 'node:assert';
import { setupDom } from './lib/harness';

setupDom({});
const storage: any = await import('../../src/db/storage');
const { scrubInternalBackupJson } = await import('../../src/lib/atRestCrypto');
const ls: any = (globalThis as any).localStorage;
const usedHash = 'a'.repeat(64);
ls.setItem('agri-license-transfer-used', JSON.stringify([usedHash]));
ls.setItem('agri-license-transferred-out', JSON.stringify(
  { codeKey: 'c123-10', tokenHash: 'b'.repeat(64), transferCount: 2, at: 123 }));
ls.setItem('agri-lock-marker', JSON.stringify({ enabled: true, pinFingerprint: 'fp', at: 1 }));
ls.setItem('agri-trusted-time-floor', '1893456000000');

const data: any = {
  ...storage.getDefaultData(),
  license: { activated: true, type: 'permanent', machineId: 'HW-A', licenseCode: 'AGRI2.payload.signature' },
  stockReceipts: [{ id: 'sr1', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 50,
      costCorrection: { unitCost: 50, quantity: 10, sourceNote: 'فاتورة مورد', correctedAt: '2026-12-16T00:00:00Z', basis: 'owner-entered' } }],
    totalValue: 500, paidAmount: 0, notes: '', createdAt: '2026-12-01T00:00:00Z' }]
};
const complete = storage.buildCompleteBackup(data);
const completeJson = JSON.stringify(complete);
assert.ok(completeJson.includes('AGRI2.payload.signature'), 'تصدير شامل: كود التفعيل موجود بطلب المالك');
assert.ok(completeJson.includes('costCorrection') && completeJson.includes('فاتورة مورد'),
  'تصدير شامل: سجل تصحيح التكلفة ومصدره موجودان');
assert.deepStrictEqual(complete.deviceState.licenseTransferTokensUsed, [usedHash], 'رموز مستعملة في حالة الجهاز');
assert.strictEqual(complete.deviceState.licenseTransferredOut.transferCount, 2, 'شاهد التعطيل في حالة الجهاز');
assert.strictEqual(complete.deviceState.lockMarker.enabled, true, 'علامة القفل في حالة الجهاز');
assert.strictEqual(complete.deviceState.trustedTimeFloor, 1893456000000, 'أرضية الوقت في حالة الجهاز');

// نسخة داخلية: أسرار مجرّدة، شاهد النقل باقٍ (استرجاعها ما بيحييش منقولًا)
const internal = scrubInternalBackupJson(completeJson);
assert.ok(!internal.includes('AGRI2.payload.signature'), 'داخلية: كود التفعيل مجرّد');
assert.ok(internal.includes('licenseTransferredOut'), 'داخلية: شاهد التعطيل باقٍ');
assert.ok(internal.includes('costCorrection'), 'داخلية: تصحيح التكلفة باقٍ (مش سر)');

// استيراد حالة أقدم: ما بيحييش رمزًا ولا بيلغي شاهدًا ولا بينزّل أرضية
await storage.applyDeviceState({
  licenseTransferTokensUsed: ['c'.repeat(64)],
  licenseTransferredOut: null,
  trustedTimeFloor: 1000,
  lockMarker: { enabled: false, pinFingerprint: '', at: 2 }
});
const usedAfter = JSON.parse(ls.getItem('agri-license-transfer-used'));
assert.ok(usedAfter.includes(usedHash) && usedAfter.includes('c'.repeat(64)), 'دمج المستعمل اتحاد بس');
assert.strictEqual(JSON.parse(ls.getItem('agri-license-transferred-out')).transferCount, 2,
  'استيراد بلا شاهد ما بيلغيش شاهدًا قائمًا');
assert.strictEqual(ls.getItem('agri-trusted-time-floor'), '1893456000000', 'أرضية الوقت ما بتنزلش بالاستيراد');
assert.strictEqual(JSON.parse(ls.getItem('agri-lock-marker')).enabled, true,
  'علامة قفل مفعَّلة ما بتتطفيش باستيراد أقدم');

console.log('PASS E983: تصدير شامل كامل بكود التفعيل والتصحيحات وحالة الجهاز + داخلية مجرّدة الأسرار بشاهد نقل + دمج استيراد بالأشد فقط');
