/**
 * E1032 (بند 6 — الحفظ التفاضلي، قاعدة اليقين أو التأكد):
 * الحفظة الصغيرة لا تعيد بناء المحل: لا نسخ عميق، لا ختم كامل،
 * لا تسلسل أقسام لم تتغيّر، وتتحقق بعد الكتابة. أرقام مشغّلة:
 * عميل افتتاحي 100 + فاتورة 200 − تحصيل 150 = 150، تسوية 50 ⇒ 100.
 * حدود: Node/jsdom + SQLite حقيقي في الذاكرة — لا جهاز أندرويد
 * ولا Keystore ولا بلجن Capacitor الحقيقي.
 */
import assert from 'node:assert';
import { setupDom, makeData, forceNativeForTest } from './lib/harness';

process.env.NODE_ENV = 'test';
setupDom({});
const storage: any = await import('../../src/db/storage');
const integrity: any = await import('../../src/lib/dataIntegrity');
const statement: any = await import('../../src/lib/statement');
let checks = 0;
const ok = (c: any, m: string) => { checks++; assert.ok(c, m); };
const eq = (a: any, b: any, m: string) => { checks++; assert.strictEqual(a, b, `${m}: ${a} ≠ ${b}`); };
const now = new Date().toISOString();
const seed = (over: any = {}) => makeData({
  customers: [{ id: 'c1', name: 'عميل أول', phone: '', address: '', openingBalance: 100, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف أول', unit: 'عبوة', purchasePrice: 60, salePrice: 100, currentStock: 7, createdAt: now, updatedAt: now }],
  invoices: [{
    id: 'i1', number: 'INV-261201-0001', customerId: 'c1', customerName: 'عميل أول',
    items: [{ productId: 'p1', productName: 'صنف أول', quantity: 2, unitPrice: 100, total: 200, costAtSale: 60 }],
    subtotal: 200, discount: 0, total: 200, date: '2026-12-01', createdAt: now, updatedAt: now
  }],
  collections: [{ id: 'col1', invoiceId: 'i1', customerId: 'c1', customerName: 'عميل أول', amount: 150, date: '2026-12-02', createdAt: now }],
  inventoryLayers: [{ id: 'lay1', productId: 'p1', quantity: 7, unitCost: 60, receiptId: 'sr1', date: '2026-12-01' }],
  customerSettlements: [{ id: 'set1', customerId: 'c1', customerName: 'عميل أول', amount: 50, date: '2026-12-03', createdAt: now }],
  ...over
});

// ── بصمة v2: ختم داخلي، عبث يُكشف، تصدير legacy يقرأه الأقدم ──
{
  const d = seed();
  const sealed = integrity.withIntegrity(d);
  ok(/^v2:[0-9a-f]{16}$/.test(sealed.integrityHash), 'ختم v2 بصيغته');
  eq(integrity.verifyIntegrity(sealed), 'ok', 'v2 سليم يتحقق');
  const tampered = JSON.parse(JSON.stringify(sealed));
  tampered.invoices[0].total = 201;
  eq(integrity.verifyIntegrity(tampered), 'tampered', 'عبث بفاتورة واحدة يُكشف');
  const exported = storage.buildCompleteBackup(sealed);
  ok(/^[0-9a-f]{64}$/.test(exported.integrityHash), 'تصدير بختم legacy ‏64 hex بلا v2');
  eq(integrity.verifyIntegrity(exported), 'ok', 'ختم التصدير يتحقق بالصيغة القديمة');
  // ترتيب مفاتيح مختلف = نفس المحتوى = نفس البصمة
  const reordered = JSON.parse(JSON.stringify(sealed));
  const inv = reordered.invoices[0];
  reordered.invoices[0] = Object.fromEntries(Object.entries(inv).reverse());
  eq(integrity.computeIntegrityHashV2(reordered), sealed.integrityHash, 'ترتيب المفاتيح لا يغيّر البصمة');
  // تجميد سطحي خارجي لا يخدع الكاش: ابن قابل للتعديل يُحسب طازجاً
  const shallow: any = { a: { x: 1 } };
  Object.freeze(shallow);
  const h1 = integrity.computeIntegrityHashV2(shallow);
  shallow.a.x = 2;
  ok(integrity.computeIntegrityHashV2(shallow) !== h1, 'تجميد سطحي + تعديل ابن يغيّر البصمة');
  // دائري يرمي، BigInt يرمي — نفس القانونية القديمة
  const circ: any = {}; circ.self = circ;
  assert.throws(() => integrity.computeIntegrityHashV2(circ), TypeError); checks++;
  assert.throws(() => integrity.computeIntegrityHashV2({ n: 1n }), TypeError); checks++;
}

// ── حفظة: أقسام مختومة مجمّدة، تدقيق لا يعدّل المختوم، أرقام ثابتة ──
{
  eq(storage.saveData(seed(), { allowEmpty: true, allowStaleWrite: true }), true, 'حفظ تأسيسي');
  const sealed = storage.loadData();
  eq(statement.customerBalance('c1', sealed), 100, 'رصيد: 100+200−150−50 = 100');
  ok(Object.isFrozen(sealed.invoices) && Object.isFrozen(sealed.invoices[0]),
    'أقسام المختوم وصفوفه مجمّدة بعمق');
  assert.throws(() => { sealed.invoices[0].total = 999; }, TypeError); checks++;
  const auditBefore = sealed.auditLogs.length;
  storage.addAudit('test_action', 'invoice', 'i1', 'اختبار تدقيق');
  eq(sealed.auditLogs.length, auditBefore, 'addAudit لا يعدّل قائمة المختوم السابق');
  const after = storage.loadData();
  eq(after.auditLogs.length, auditBefore + 1, 'سطر التدقيق اتحفظ');
  eq(statement.customerBalance('c1', after), 100, 'الرصيد ثابت بعد التدقيق');
  eq(integrity.verifyIntegrity(after), 'ok', 'بصمة ما بعد التدقيق سليمة');
  // مصروف صغير: هوية الفواتير ثابتة (لا نسخ عميق)
  const invRef = after.invoices;
  const withExp = { ...after, expenses: [...(after.expenses || []),
    { id: 'e1', category: 'نقل', amount: 30, date: '2026-12-04', createdAt: now }] };
  eq(storage.saveData(withExp), true, 'حفظ مصروف');
  ok(storage.loadData().invoices === invRef, 'قسم الفواتير بهويته — لا نسخ عميق في الحفظة');
  eq(statement.customerBalance('c1', storage.loadData()), 100, 'الرصيد ثابت بعد المصروف');
}

// ── قاعدة هاتف وهمية بSQLite حقيقي: تسلسل المتغيّر بس + تحقق بعد كتابة ──
{
  await forceNativeForTest(true);
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE app_data (id INTEGER PRIMARY KEY CHECK (id = 1),
      json_blob TEXT NOT NULL, updated_at TEXT, write_token TEXT);`);
    const cap: any = await import('../../src/db/capacitorDb');
    let corruptNextMeta = false;
    cap.capacitorDbIo.getConnection = async () => ({
      query: async (sql: string) => ({ values: db.prepare(sql).all() }),
      run: async (sql: string, params: any[]) => {
        const r = db.prepare(sql).run(...params);
        if (corruptNextMeta && sql.includes('app_sections') && params[0] === '__meta__') {
          corruptNextMeta = false;
          db.prepare("UPDATE app_sections SET section_hash = 'corrupt' WHERE section = '__meta__'").run();
        }
        return { changes: { changes: r.changes } };
      },
      execute: async (sql: string) => { db.exec(sql); }
    });
    const invoices = Array.from({ length: 5000 }, (_, i) => ({
      id: `d${i}`, number: `INV-${i}`, customerId: 'c1', customerName: 'عميل أول',
      items: [{ productId: 'p1', quantity: 1, unitPrice: 10, total: 10, costAtSale: 6 }],
      subtotal: 10, discount: 0, total: 10, date: '2026-01-01', createdAt: now, updatedAt: now
    }));
    const base: any = seed({ invoices });
    integrity.freezeDeep(base.invoices);
    base.savedAt = new Date().toISOString(); base.writeToken = 'e1032-1'; base.revision = 1;
    await cap.saveToCapacitorData(base, { allowStaleWrite: true });
    const first = cap.getLastDifferentialSaveStats();
    ok(first.changedSections.includes('invoices@0') && first.changedSections.includes('invoices@2'),
      'أول حفظة تكتب كتل الفواتير');
    // مصروف واحد فوق 5000 فاتورة: لا تسلسل فواتير
    const next: any = { ...base,
      expenses: [{ id: 'e9', category: 'نقل', amount: 5, date: '2026-01-02', createdAt: now }],
      savedAt: new Date(Date.now() + 1000).toISOString(), writeToken: 'e1032-2', revision: 2 };
    await cap.saveToCapacitorData(next);
    const second = cap.getLastDifferentialSaveStats();
    assert.deepStrictEqual(second.changedSections.slice().sort(), ['__meta__', 'expenses']); checks++;
    ok(second.serializedBytes < 20000, `تسلسل الحفظة الصغيرة صغير: ${second.serializedBytes} بايت`);
    ok(second.cachedSections >= 3, `كتل من الكاش بالهوية: ${second.cachedSections}`);
    // تعديل فاتورة في الكتلة الأخيرة: كتلتها بس
    const editedInvoices = base.invoices.slice();
    editedInvoices[4999] = { ...editedInvoices[4999], total: 11 };
    integrity.freezeDeep(editedInvoices[4999]);
    const third: any = { ...next, invoices: editedInvoices,
      savedAt: new Date(Date.now() + 2000).toISOString(), writeToken: 'e1032-3', revision: 3 };
    await cap.saveToCapacitorData(third);
    const thirdStats = cap.getLastDifferentialSaveStats();
    assert.deepStrictEqual(thirdStats.changedSections.slice().sort(), ['__meta__', 'invoices@2']); checks++;
    const loaded = JSON.parse(await cap.loadFromCapacitor());
    eq(loaded.invoices.length, 5000, 'إغلاق/فتح من الأقسام: 5000 فاتورة');
    eq(loaded.invoices[4999].total, 11, 'التعديل وصل القرص');
    eq(loaded.expenses[0].amount, 5, 'المصروف وصل القرص');
    // صف غير مجمّد عُدّل في مكانه: الكاش لا يخدع، القيمة الجديدة تتكتب
    const mutable = [{ id: 'm1', category: 'أ', amount: 1, date: '2026-01-03', createdAt: now }];
    const fourth: any = { ...third, expenses: mutable,
      savedAt: new Date(Date.now() + 3000).toISOString(), writeToken: 'e1032-4', revision: 4 };
    await cap.saveToCapacitorData(fourth);
    mutable[0].amount = 77;
    const fifth: any = { ...fourth,
      savedAt: new Date(Date.now() + 4000).toISOString(), writeToken: 'e1032-5', revision: 5 };
    await cap.saveToCapacitorData(fifth);
    const loaded2 = JSON.parse(await cap.loadFromCapacitor());
    eq(loaded2.expenses[0].amount, 77, 'تعديل في المكان لصف غير مجمّد لا يضيع بصمت');
    // تحقق بعد الكتابة: بصمة قسم تالفة على القرص = فشل صريح
    corruptNextMeta = true;
    const sixth: any = { ...fifth, expenses: [{ ...mutable[0], amount: 78 }],
      savedAt: new Date(Date.now() + 5000).toISOString(), writeToken: 'e1032-6', revision: 6 };
    let verifyFailed = false;
    try { await cap.saveToCapacitorData(sixth); }
    catch (e: any) { verifyFailed = !!e?.postWriteVerifyFailed; }
    ok(verifyFailed, 'اختلاف التحقق بعد الكتابة يرمي فشلًا مسمّى لا نجاحًا صامتًا');
  } finally {
    await forceNativeForTest(false);
  }
}

console.log(`PASS e1032 differential save: ${checks} checks`);
