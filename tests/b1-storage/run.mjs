/**
 * B1 storage acceptance cases — run the REAL src/db/storage.ts,
 * src/db/capacitorDb.ts and src/lib/saveBaseline.ts under Node type stripping
 * with bare-package stubs (no node_modules needed, Node >= 22.18).
 *
 *   node --import ./tests/b1-storage/register.mjs tests/b1-storage/run.mjs
 *   node --import ./tests/b1-storage/register.mjs tests/b1-storage/run.mjs <case>
 *
 * Each case runs in its own process (module state is per-session by design).
 * Covers U-002/U-003/U-004/U-006/U-008/U-009/U-039/U-040/U-042 storage side.
 * This does NOT replace device/Electron verification.
 */
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const T0 = '2026-12-15T10:00:00.000Z';
const cust = (id, name = id) => ({
  id, name, phone: '', address: '', region: '', notes: '', status: 'active',
  openingBalance: 0, createdAt: T0, updatedAt: T0,
});
function makeData(over = {}) {
  return {
    customers: [], representatives: [], products: [], invoices: [], collections: [],
    returns: [], stockReceipts: [], openingStockDocs: [], inventoryLayers: [],
    representativeReturns: [], payments: [], stockMovements: [],
    settings: { name: 'محل', phone: '', address: '', currency: 'ج.م', profitPassword: '' },
    license: { activated: false, type: 'trial', machineId: '' },
    auditLogs: [], trialStart: T0, trialPeriodDays: 30, schemaVersion: 2,
    savedAt: T0, revision: 1, ...over,
  };
}
function setupEnv({ native = false } = {}) {
  const store = new Map();
  const listeners = {};
  globalThis.__fakeNative = native;
  globalThis.__fakeDb = {
    row: null, createCount: 0, delayMs: 0, failRun: false, onQueryOnce: null,
    executeSql: [], columns: ['id', 'json_blob', 'updated_at'], queryDelayMs: 0,
  };
  globalThis.__quotaFail = null;
  globalThis.localStorage = {
    get length() { return store.size; },
    key: (i) => [...store.keys()][i] ?? null,
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      if (globalThis.__quotaFail && globalThis.__quotaFail(k, String(v))) {
        throw new Error('QuotaExceededError');
      }
      store.set(k, String(v));
    },
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
  globalThis.window = globalThis;
  globalThis.addEventListener = (type, fn) => { (listeners[type] ||= []).push(fn); };
  globalThis.removeEventListener = () => {};
  globalThis.__dispatchStorage = (key, newValue) => {
    for (const fn of listeners.storage || []) fn({ key, newValue, oldValue: null });
  };
  globalThis.__listeners = listeners;
  delete globalThis.electronAPI;
  return store;
}
const KEY = 'agri-plus-data';
const mirror = () => JSON.parse(globalThis.localStorage.getItem(KEY));
const withTimeout = (p, ms, label) => {
  let timer;
  return Promise.race([
    p, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('TIMEOUT: ' + label)), ms); }),
  ]).finally(() => clearTimeout(timer));
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const cases = {
  // U-040: decideSave with no baseline must not overwrite a newer disk copy
  async 'decide-save-no-baseline'() {
    setupEnv();
    const { decideSave } = await import('../../src/lib/saveBaseline.ts');
    assert.strictEqual(decideSave({ diskSavedAt: 2000, baselineSavedAt: 0, mineSavedAt: 3000 }), 'refuse');
    assert.strictEqual(decideSave({ diskSavedAt: 0, baselineSavedAt: 0, mineSavedAt: 3000 }), 'write');
    assert.strictEqual(decideSave({ diskSavedAt: 2000, baselineSavedAt: 2000, mineSavedAt: 3000 }), 'write');
    assert.strictEqual(decideSave({ diskSavedAt: 3000, baselineSavedAt: 2000, mineSavedAt: 3000 }), 'write');
  },

  // U-002: deliberate restore of an older copy passes EVERY stale gate and
  // lands above the disk revision; a normal stale save is still refused.
  async 'allow-stale-all-gates'() {
    setupEnv();
    const st = await import('../../src/db/storage.ts');
    globalThis.localStorage.setItem(KEY, JSON.stringify(makeData({
      customers: [cust('c1')], revision: 10, savedAt: T0,
    })));
    const loaded = st.loadData();
    assert.strictEqual(loaded.revision, 10);
    // another writer lands rev 99 with a future savedAt
    const future = new Date(Date.now() + 3600e3).toISOString();
    globalThis.localStorage.setItem(KEY, JSON.stringify(makeData({
      customers: [cust('c1'), cust('cX')], revision: 99, savedAt: future,
    })));
    const older = makeData({ customers: [cust('c1')], revision: 5, savedAt: T0 });
    assert.strictEqual(st.saveData(older, { allowStaleWrite: true }), true,
      'deliberate older restore must succeed');
    const disk = mirror();
    assert.ok(disk.revision > 99, 'revision must land above disk: ' + disk.revision);
    assert.ok(Date.parse(disk.savedAt) > Date.parse(future), 'savedAt must land above disk');
    assert.deepStrictEqual(disk.customers.map(c => c.id), ['c1']);
    // control: normal stale save still refused
    globalThis.localStorage.setItem(KEY, JSON.stringify(makeData({
      customers: [cust('c1'), cust('cY')], revision: 500,
      savedAt: new Date(Date.now() + 7200e3).toISOString(),
    })));
    assert.strictEqual(st.saveData(makeData({ customers: [cust('c1')], revision: 6 })), false,
      'normal stale writer still refused');
  },

  // U-003: DB winner (newer than a non-empty mirror) sets the session
  // baseline, so the next save is not locked out.
  async 'winner-baseline-capacitor'() {
    setupEnv({ native: true });
    const dbData = makeData({
      customers: [cust('c1'), cust('c2')], revision: 12,
      savedAt: '2026-12-15T12:00:00.000Z',
    });
    globalThis.__fakeDb.row = { json_blob: JSON.stringify(dbData), updated_at: dbData.savedAt };
    globalThis.localStorage.setItem(KEY, JSON.stringify(makeData({
      customers: [cust('c1')], revision: 3, savedAt: T0,
    })));
    const st = await import('../../src/db/storage.ts');
    const loaded = await st.loadDataAsync();
    assert.deepStrictEqual(loaded.customers.map(c => c.id), ['c1', 'c2'], 'DB winner loaded');
    assert.strictEqual(st.getSessionBaselineRevision(), 12, 'baseline revision = winner');
    assert.strictEqual(st.getSessionBaseline(), Date.parse(dbData.savedAt), 'baseline savedAt = winner');
    const edit = { ...loaded, customers: [...loaded.customers, cust('c3')] };
    assert.strictEqual(st.saveData(edit), true, 'save after winner load must not lock');
    await withTimeout(st.awaitPendingPhoneWrite(), 2000, 'phone write');
    const row = JSON.parse(globalThis.__fakeDb.row.json_blob);
    assert.deepStrictEqual(row.customers.map(c => c.id), ['c1', 'c2', 'c3'], 'edit reached DB');
  },

  // U-004: a second save inside 150ms must not orphan the first waiter.
  async 'pending-second-save'() {
    setupEnv({ native: true });
    globalThis.localStorage.setItem(KEY, JSON.stringify(makeData({ customers: [cust('c1')] })));
    const st = await import('../../src/db/storage.ts');
    await st.loadDataAsync();
    const d1 = { ...st.loadData(), customers: [cust('c1'), cust('c2')] };
    assert.strictEqual(st.saveData(d1), true);
    const waiter = st.awaitPendingPhoneWrite();
    const d2 = { ...st.loadData(), customers: [cust('c1'), cust('c2'), cust('c3')] };
    assert.strictEqual(st.saveData(d2), true);
    assert.strictEqual(await withTimeout(waiter, 2000, 'first waiter'), true);
    const row = JSON.parse(globalThis.__fakeDb.row.json_blob);
    assert.deepStrictEqual(row.customers.map(c => c.id), ['c1', 'c2', 'c3']);
  },

  // U-004: flush settles pending waiters instead of cancelling them forever.
  async 'pending-flush'() {
    setupEnv({ native: true });
    globalThis.localStorage.setItem(KEY, JSON.stringify(makeData({ customers: [cust('c1')] })));
    const st = await import('../../src/db/storage.ts');
    await st.loadDataAsync();
    const d1 = { ...st.loadData(), customers: [cust('c1'), cust('c2')] };
    assert.strictEqual(st.saveData(d1), true);
    const waiter = st.awaitPendingPhoneWrite();
    assert.strictEqual(await st.flushToSqlite(), true);
    assert.strictEqual(await withTimeout(waiter, 2000, 'flush waiter'), true);
    const row = JSON.parse(globalThis.__fakeDb.row.json_blob);
    assert.deepStrictEqual(row.customers.map(c => c.id), ['c1', 'c2']);
  },

  // U-008: phone DB failure during import rolls the mirror back too —
  // restart must not show the unconfirmed import.
  async 'import-phone-failure-rollback'() {
    setupEnv({ native: true });
    const seededImport = makeData({ customers: [cust('c1')] });
    seededImport.settings.profitPassword = 'pbkdf2$120000$aa$bb';
    globalThis.localStorage.setItem(KEY, JSON.stringify(seededImport));
    const st = await import('../../src/db/storage.ts');
    await st.loadDataAsync();
    globalThis.__fakeDb.failRun = true;
    const file = JSON.stringify(makeData({ customers: [cust('c9')] }));
    const res = await withTimeout(st.importFromJSON(file, { acknowledgeMissing: true }), 3000, 'import');
    assert.strictEqual(res.success, false, 'import must fail: ' + res.message);
    assert.strictEqual(mirror().counts.customers, 1, 'Band B: metadata mirror rolled back');
    assert.deepStrictEqual(st.loadData().customers.map(c => c.id), ['c1'], 'cache rolled back');
  },

  // U-008/U-004: a stale earlier save failure + flush during import must not
  // fail (or hang) an import whose write actually landed.
  async 'import-after-prior-failure-flush'() {
    setupEnv({ native: true });
    const seededImport = makeData({ customers: [cust('c1')] });
    seededImport.settings.profitPassword = 'pbkdf2$120000$aa$bb';
    globalThis.localStorage.setItem(KEY, JSON.stringify(seededImport));
    const st = await import('../../src/db/storage.ts');
    await st.loadDataAsync();
    globalThis.__fakeDb.failRun = true;
    st.saveData({ ...st.loadData(), customers: [cust('c1'), cust('cx')] });
    await sleep(250);
    assert.ok(st.getLastSaveFailure(), 'prior failure recorded');
    globalThis.__fakeDb.failRun = false;
    const file = JSON.stringify(makeData({ customers: [cust('c9')] }));
    const importPromise = st.importFromJSON(file, { acknowledgeMissing: true });
    await sleep(30); // import save scheduled, not yet written
    await st.flushToSqlite();
    const res = await withTimeout(importPromise, 3000, 'import with flush');
    assert.strictEqual(res.success, true, 'import succeeds: ' + res.message);
    assert.deepStrictEqual(JSON.parse(globalThis.__fakeDb.row.json_blob).customers.map(c => c.id), ['c9']);
  },

  // U-008 (Electron side, storage logic only): DB import landed but mirror
  // save fails => attempt DB rollback with the previous data, truthful msg.
  async 'import-electron-rollback'() {
    setupEnv();
    globalThis.localStorage.setItem(KEY, JSON.stringify(makeData({ customers: [cust('c1')] })));
    const st = await import('../../src/db/storage.ts');
    st.loadData();
    const dbCalls = [];
    globalThis.electronAPI = {
      dbLoad: async () => ({ success: true, data: null }),
      getUserDataPath: async () => '/tmp/x',
      writeFile: async () => ({ success: true }),
      dbImportJson: async (json) => {
        dbCalls.push(JSON.parse(json).customers.map(c => c.id));
        if (dbCalls.length === 1) {
          // mirror quota dies right after the DB import lands
          globalThis.__quotaFail = (k) => k === KEY;
        }
        return { success: true };
      },
    };
    const file = JSON.stringify(makeData({ customers: [cust('c9')] }));
    const res = await st.importFromJSON(file, { acknowledgeMissing: true });
    globalThis.__quotaFail = null;
    assert.strictEqual(res.success, false, 'import reports failure');
    assert.deepStrictEqual(dbCalls, [['c9'], ['c1']], 'DB rolled back to previous data');
    assert.deepStrictEqual(mirror().customers.map(c => c.id), ['c1'], 'mirror unchanged');
  },

  // U-006: winner write is re-sealed (normalize changed content) without
  // advancing savedAt/revision.
  async 'winner-sealed'() {
    setupEnv({ native: true });
    const integrity = await import('../../src/lib/dataIntegrity.ts');
    const dbData = makeData({
      customers: [cust('c1')], revision: 7, savedAt: '2026-12-15T12:00:00.000Z',
      invoices: [{
        id: 'i1', number: 'INV-1', customerId: 'c1', customerName: 'c1', date: '2026/12/01',
        items: [], subtotal: 0, discount: 0, total: 0, paid: 0, remaining: 0,
        createdAt: T0, updatedAt: T0,
      }],
    });
    const sealedDb = integrity.withIntegrity(dbData);
    globalThis.__fakeDb.row = { json_blob: JSON.stringify(sealedDb), updated_at: dbData.savedAt };
    globalThis.localStorage.setItem(KEY, JSON.stringify(makeData({
      customers: [cust('c1')], revision: 2, savedAt: T0,
    })));
    const st = await import('../../src/db/storage.ts');
    await st.loadDataAsync();
    const disk = mirror();
    assert.strictEqual(disk.__agriMirrorMeta, 1, 'Band B: native mirror is metadata only');
    assert.strictEqual(disk.savedAt, dbData.savedAt, 'savedAt not advanced by load');
    assert.strictEqual(disk.revision, 7, 'revision not advanced by load');
    assert.strictEqual(st.loadData().invoices[0].date, '2026-12-01', 'date normalized');
    assert.strictEqual(st.isIntegrityUnverified(), false, 'no false tamper flag');
  },

  // U-006: wipe path (saveDataToSqlite) seals + advances; flush re-seals a
  // cache whose hash no longer matches its content.
  async 'wipe-and-flush-sealed'() {
    setupEnv({ native: true });
    const integrity = await import('../../src/lib/dataIntegrity.ts');
    const seed = makeData({ customers: [cust('c1')], revision: 4 });
    globalThis.__fakeDb.row = { json_blob: JSON.stringify(seed), updated_at: seed.savedAt };
    globalThis.localStorage.setItem(KEY, JSON.stringify(seed));
    const st = await import('../../src/db/storage.ts');
    await st.loadDataAsync();
    const empty = makeData({ customers: [], revision: 4, savedAt: T0 });
    delete empty.integrityHash;
    assert.strictEqual(await st.saveDataToSqlite(empty, { allowEmpty: true }), true);
    const row = JSON.parse(globalThis.__fakeDb.row.json_blob);
    assert.strictEqual(integrity.verifyIntegrity(row), 'ok', 'wipe blob sealed');
    assert.ok(row.revision > 4, 'wipe revision advanced: ' + row.revision);
    assert.ok(Date.parse(row.savedAt) > Date.parse(T0), 'wipe savedAt advanced');
    // flush with a mutated-but-unsealed cache
    const mutated = { ...st.loadData(), customers: [cust('c7')] };
    st.restoreMemoryCache(mutated);
    assert.strictEqual(await st.flushToSqlite(), true);
    const row2 = JSON.parse(globalThis.__fakeDb.row.json_blob);
    assert.strictEqual(integrity.verifyIntegrity(row2), 'ok', 'flush blob sealed');
    assert.deepStrictEqual(row2.customers.map(c => c.id), ['c7']);
  },

  // U-006/U-009: flush must not launder tampered data into the DB.
  async 'flush-tampered-refused'() {
    setupEnv({ native: true });
    const integrity = await import('../../src/lib/dataIntegrity.ts');
    const seed = integrity.withIntegrity(makeData({ customers: [cust('c1')] }));
    const tampered = { ...seed, customers: [cust('c1'), cust('evil')] };
    globalThis.__fakeDb.row = { json_blob: JSON.stringify(seed), updated_at: seed.savedAt };
    globalThis.localStorage.setItem(KEY, JSON.stringify(tampered));
    const st = await import('../../src/db/storage.ts');
    st.loadData();
    assert.strictEqual(st.isIntegrityUnverified(), true, 'tamper detected');
    assert.strictEqual(await st.flushToSqlite(), false, 'flush refused');
    assert.deepStrictEqual(
      JSON.parse(globalThis.__fakeDb.row.json_blob).customers.map(c => c.id), ['c1'],
      'DB unchanged');
  },

  // U-009: equal savedAt, different content => loser kept as recovery copy.
  async 'tie-recovery'() {
    setupEnv({ native: true });
    const dbData = makeData({ customers: [cust('db1')], revision: 5, savedAt: T0 });
    globalThis.__fakeDb.row = { json_blob: JSON.stringify(dbData), updated_at: T0 };
    globalThis.localStorage.setItem(KEY, JSON.stringify(makeData({
      customers: [cust('local1')], revision: 5, savedAt: T0,
    })));
    const st = await import('../../src/db/storage.ts');
    const loaded = await st.loadDataAsync();
    assert.deepStrictEqual(loaded.customers.map(c => c.id), ['db1']);
    const keys = [];
    for (let i = 0; i < globalThis.localStorage.length; i++) keys.push(globalThis.localStorage.key(i));
    const rec = keys.filter(k => k.startsWith('agri-plus-recovery-'));
    assert.ok(rec.length >= 1, 'recovery copy kept on tie: ' + keys.join(','));
    assert.ok(globalThis.localStorage.getItem(rec[0]).includes('local1'), 'loser content preserved');
  },

  // U-009: no save while the initial DB load is still in flight.
  async 'save-during-load-refused'() {
    setupEnv({ native: true });
    const dbData = makeData({
      customers: [cust('c1'), cust('c2')], revision: 9,
      savedAt: '2026-12-15T12:00:00.000Z',
    });
    globalThis.__fakeDb.row = { json_blob: JSON.stringify(dbData), updated_at: dbData.savedAt };
    globalThis.__fakeDb.queryDelayMs = 300;
    globalThis.localStorage.setItem(KEY, JSON.stringify(makeData({
      customers: [cust('c1')], revision: 2, savedAt: T0,
    })));
    const st = await import('../../src/db/storage.ts');
    const loading = st.loadDataAsync();
    await sleep(30);
    const early = { ...st.loadData(), customers: [cust('early')] };
    assert.strictEqual(st.saveData(early), false, 'save during load refused');
    const loaded = await loading;
    assert.deepStrictEqual(loaded.customers.map(c => c.id), ['c1', 'c2'], 'DB winner not overwritten');
    assert.strictEqual(st.saveData({ ...loaded, customers: [...loaded.customers, cust('c3')] }), true,
      'save after load works');
    await withTimeout(st.awaitPendingPhoneWrite(), 2000, 'phone write');
  },

  // U-009: loadData normalizes like the DB path (legacy link), not shape-only.
  async 'load-data-normalizes'() {
    setupEnv();
    const seed = makeData({
      customers: [cust('c1', 'عميل')],
      invoices: [{
        id: 'i1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
        items: [], subtotal: 5, discount: 0, total: 5, paid: 0, remaining: 5,
        createdAt: T0, updatedAt: T0,
      }],
      collections: [{
        id: 'col1', customerId: 'c1', customerName: 'عميل', amount: 5, date: '2026-12-01',
        notes: 'تحصيل مع فاتورة INV-1', createdAt: T0,
      }],
    });
    globalThis.localStorage.setItem(KEY, JSON.stringify(seed));
    const st = await import('../../src/db/storage.ts');
    const loaded = st.loadData();
    assert.strictEqual(loaded.collections[0].invoiceId, 'i1', 'legacy row linked on mirror load');
  },

  // U-039: recovery/corrupt/pre-update copies are listed, pruned by
  // count+budget, and restorable through storage.
  async 'aux-backups-prune-restore'() {
    setupEnv();
    const st = await import('../../src/db/storage.ts');
    globalThis.localStorage.setItem(KEY, JSON.stringify(makeData({ customers: [cust('c1')] })));
    st.loadData();
    const big = 'x'.repeat(200 * 1024);
    for (let i = 0; i < 8; i++) {
      globalThis.localStorage.setItem(`agri-plus-recovery-local-2026-12-0${i + 1}T00:00:00.000Z`, big);
      globalThis.localStorage.setItem(`agri-plus-data-corrupt-2026-12-0${i + 1}T00-00-00-000Z`, big);
    }
    // نسخة قبل التحديث الحقيقية داخلية: ما بتبلعش محتوى نسخ مساعدة
    const preUpdate = JSON.stringify(await st.buildCompleteBackupAsync(
      makeData({ customers: [cust('cPre')] }),
      { includeSafetyFiles: false, includeSnapshotContent: false }));
    globalThis.localStorage.setItem('agri-plus-pre-update-2026-12-10T00-00-00-000Z', preUpdate);
    globalThis.localStorage.setItem('agri-plus-pre-update-latest',
      'agri-plus-pre-update-2026-12-10T00-00-00-000Z');
    assert.strictEqual(typeof st.listRecoveryBackups, 'function', 'listRecoveryBackups exists');
    assert.strictEqual(typeof st.pruneAuxiliaryBackups, 'function', 'pruneAuxiliaryBackups exists');
    const before = st.listRecoveryBackups();
    assert.ok(before.some(b => b.kind === 'pre-update'), 'pre-update listed');
    assert.ok(before.some(b => b.kind === 'recovery'), 'recovery listed');
    assert.ok(before.some(b => b.kind === 'corrupt'), 'corrupt listed');
    st.pruneAuxiliaryBackups();
    const after = st.listRecoveryBackups();
    const auxBytes = after.reduce((s, b) => s + b.bytes, 0);
    assert.ok(after.filter(b => b.kind === 'recovery').length <= 3, 'recovery count capped');
    assert.ok(after.filter(b => b.kind === 'corrupt').length <= 3, 'corrupt count capped');
    assert.ok(auxBytes <= st.AUX_BACKUP_BUDGET_BYTES, `aux budget respected: ${auxBytes}`);
    assert.ok(after.some(b => b.kind === 'pre-update'), 'newest pre-update kept');
    const res = await st.restoreSafetyBackup('agri-plus-pre-update-2026-12-10T00-00-00-000Z');
    assert.strictEqual(res.success, true, 'pre-update restorable: ' + res.message);
    assert.deepStrictEqual(mirror().customers.map(c => c.id), ['cPre']);
    const bad = await st.restoreSafetyBackup('agri-plus-pre-update-latest');
    assert.strictEqual(bad.success, false, 'latest pointer is not a backup');
  },

  // U-040: conditional UPDATE — a writer landing between check and write
  // is not overwritten.
  async 'capacitor-conditional-update'() {
    setupEnv({ native: true });
    const cap = await import('../../src/db/capacitorDb.ts');
    const seed = makeData({ customers: [cust('c1')], savedAt: T0, revision: 1 });
    globalThis.__fakeDb.row = { json_blob: JSON.stringify(seed), updated_at: T0 };
    await cap.loadFromCapacitor();
    // other session writes after our pre-check SELECT, before our UPDATE
    const other = makeData({
      customers: [cust('c1'), cust('other')], revision: 2,
      savedAt: '2026-12-15T11:00:00.000Z',
    });
    globalThis.__fakeDb.onQueryOnce = (f) => {
      f.row = { json_blob: JSON.stringify(other), updated_at: other.savedAt };
    };
    const mine = makeData({
      customers: [cust('c1'), cust('mine')], revision: 2,
      savedAt: '2026-12-15T11:30:00.000Z',
    });
    await assert.rejects(cap.saveToCapacitor(JSON.stringify(mine)), /أحدث|refus/i);
    assert.deepStrictEqual(
      JSON.parse(globalThis.__fakeDb.row.json_blob).customers.map(c => c.id),
      ['c1', 'other'], 'other writer not overwritten');
    // deliberate stale write still lands
    await cap.saveToCapacitor(JSON.stringify(mine), { allowStaleWrite: true });
    assert.deepStrictEqual(
      JSON.parse(globalThis.__fakeDb.row.json_blob).customers.map(c => c.id),
      ['c1', 'mine']);
  },

  // U-040: one connection promise shared by concurrent callers; a failed
  // open does not poison later retries (createCount only grows on retry).
  async 'connection-single-flight'() {
    setupEnv({ native: true });
    globalThis.__fakeDb.delayMs = 60;
    globalThis.__fakeDb.row = {
      json_blob: JSON.stringify(makeData({ customers: [cust('c1')] })), updated_at: T0,
    };
    const cap = await import('../../src/db/capacitorDb.ts');
    const [a, b, c] = await Promise.all([
      cap.loadFromCapacitor(), cap.loadFromCapacitor(), cap.loadFromCapacitor(),
    ]);
    assert.ok(a && b && c, 'all loads resolve');
    assert.strictEqual(globalThis.__fakeDb.createCount, 1,
      'single createConnection: ' + globalThis.__fakeDb.createCount);
  },

  // U-040: storage event from another tab is noticed, baseline not moved.
  async 'storage-event-noticed'() {
    setupEnv();
    globalThis.localStorage.setItem(KEY, JSON.stringify(makeData({
      customers: [cust('c1')], revision: 3, savedAt: T0,
    })));
    const st = await import('../../src/db/storage.ts');
    st.loadData();
    const newer = makeData({
      customers: [cust('c1'), cust('c2')], revision: 4,
      savedAt: '2026-12-15T11:00:00.000Z',
    });
    globalThis.localStorage.setItem(KEY, JSON.stringify(newer));
    globalThis.__dispatchStorage(KEY, JSON.stringify(newer));
    assert.strictEqual(typeof st.getExternalChangeNotice, 'function');
    assert.ok(st.getExternalChangeNotice(), 'external change noticed');
    assert.strictEqual(st.getSessionBaselineRevision(), 3, 'baseline not adopted');
    assert.strictEqual(st.saveData(makeData({ customers: [cust('c1')], revision: 3 })), false,
      'stale save refused after external write');
  },

  // U-042: impossible dates are reported even on schema-current data;
  // slash dates on schema-current data are normalized + reported.
  async 'impossible-date-reported'() {
    setupEnv();
    const seed = makeData({
      customers: [cust('c1')],
      invoices: [{
        id: 'i1', number: 'INV-9', customerId: 'c1', customerName: 'c1', date: '2026-13-01',
        items: [], subtotal: 0, discount: 0, total: 0, paid: 0, remaining: 0,
        createdAt: T0, updatedAt: T0,
      }],
      collections: [{
        id: 'col1', customerId: 'c1', customerName: 'c1', amount: 5, date: '2026/11/03',
        notes: '', createdAt: T0,
      }],
    });
    globalThis.localStorage.setItem(KEY, JSON.stringify(seed));
    const st = await import('../../src/db/storage.ts');
    const loaded = st.loadData();
    const rep = st.getLastDateMigrationReport();
    assert.ok(rep && rep.invalid.length === 1, 'invalid date reported: ' + JSON.stringify(rep));
    assert.ok(/INV-9|فاتورة/.test(rep.invalid[0].label), 'row named');
    assert.strictEqual(loaded.collections[0].date, '2026-11-03', 'slash date normalized');
    assert.ok(st.describeDateMigration(rep).includes('2026-13-01'), 'warning text names the date');
  },

  // U-003 (Electron branch): DB winner sets baseline, next save not locked.
  async 'winner-baseline-electron'() {
    setupEnv();
    const dbData = makeData({
      customers: [cust('c1'), cust('c2')], revision: 12,
      savedAt: '2026-12-15T12:00:00.000Z',
    });
    globalThis.localStorage.setItem(KEY, JSON.stringify(makeData({
      customers: [cust('c1')], revision: 3, savedAt: T0,
    })));
    const saves = [];
    globalThis.electronAPI = {
      dbLoad: async () => ({ success: true, data: JSON.parse(JSON.stringify(dbData)) }),
      dbSave: async (d) => { saves.push(d); return { success: true }; },
    };
    const st = await import('../../src/db/storage.ts');
    const loaded = await st.loadDataAsync();
    assert.deepStrictEqual(loaded.customers.map(c => c.id), ['c1', 'c2']);
    assert.strictEqual(st.getSessionBaselineRevision(), 12);
    assert.strictEqual(st.saveData({ ...loaded, customers: [...loaded.customers, cust('c3')] }), true,
      'save after Electron winner load must not lock');
    await sleep(250);
    assert.ok(saves.some(d => d.customers.length === 3), 'edit reached Electron DB save');
  },

  // U-009: after a load timeout the capacitor baseline is unknown, so a
  // phone write over an existing DB copy is refused instead of overwriting.
  async 'capacitor-baseline-unknown-refuses'() {
    setupEnv({ native: true });
    const cap = await import('../../src/db/capacitorDb.ts');
    const seed = makeData({ customers: [cust('c1')], savedAt: T0, revision: 1 });
    globalThis.__fakeDb.row = { json_blob: JSON.stringify(seed), updated_at: T0 };
    await cap.loadFromCapacitor();
    cap.markCapacitorBaselineUnknown();
    const mine = makeData({
      customers: [cust('mine')], revision: 2, savedAt: '2026-12-15T11:00:00.000Z',
    });
    await assert.rejects(cap.saveToCapacitor(JSON.stringify(mine)), /أحدث/);
    assert.deepStrictEqual(
      JSON.parse(globalThis.__fakeDb.row.json_blob).customers.map(c => c.id), ['c1']);
  },

  // Wipe flow contract (AppContext): saveDataToSqlite(empty) then
  // persist(empty, allowEmpty) via saveData must both succeed, sealed.
  async 'wipe-then-persist'() {
    setupEnv({ native: true });
    const integrity = await import('../../src/lib/dataIntegrity.ts');
    const seed = makeData({ customers: [cust('c1')], revision: 4 });
    globalThis.__fakeDb.row = { json_blob: JSON.stringify(seed), updated_at: seed.savedAt };
    globalThis.localStorage.setItem(KEY, JSON.stringify(seed));
    const st = await import('../../src/db/storage.ts');
    await st.loadDataAsync();
    const empty = makeData({ customers: [], revision: 4, savedAt: T0 });
    assert.strictEqual(await st.saveDataToSqlite(empty, { allowEmpty: true }), true);
    assert.strictEqual(st.saveData(empty, { allowEmpty: true }), true, 'persist after wipe');
    assert.strictEqual(await withTimeout(st.awaitPendingPhoneWrite(), 2000, 'wipe phone write'), true);
    assert.strictEqual(mirror().counts.customers, 0, 'Band B: metadata mirror empty after wipe');
    assert.strictEqual(integrity.verifyIntegrity(JSON.parse(globalThis.__fakeDb.row.json_blob)), 'ok');
    assert.deepStrictEqual(JSON.parse(globalThis.__fakeDb.row.json_blob).customers, []);
  },

  // Fresh install: no mirror, no DB row — first save works everywhere.
  async 'fresh-install-save'() {
    setupEnv({ native: true });
    const st = await import('../../src/db/storage.ts');
    const loaded = await st.loadDataAsync();
    assert.deepStrictEqual(loaded.customers, []);
    assert.strictEqual(st.saveData({ ...loaded, customers: [cust('c1')] }), true);
    assert.strictEqual(await withTimeout(st.awaitPendingPhoneWrite(), 2000, 'first phone write'), true);
    assert.deepStrictEqual(
      JSON.parse(globalThis.__fakeDb.row.json_blob).customers.map(c => c.id), ['c1']);
  },

  // U-042: Capacitor table migration adds a missing updated_at column
  // instead of assuming the v1 shape forever.
  async 'capacitor-column-migration'() {
    setupEnv({ native: true });
    globalThis.__fakeDb.columns = ['id', 'json_blob'];
    globalThis.__fakeDb.row = {
      json_blob: JSON.stringify(makeData({ customers: [cust('c1')] })), updated_at: T0,
    };
    const cap = await import('../../src/db/capacitorDb.ts');
    await cap.loadFromCapacitor();
    assert.ok(
      globalThis.__fakeDb.executeSql.some(s => /ALTER TABLE/i.test(s) && /updated_at/i.test(s)),
      'ALTER TABLE issued: ' + JSON.stringify(globalThis.__fakeDb.executeSql));
    assert.strictEqual(typeof cap.CAPACITOR_DB_VERSION, 'number', 'DB version is a named constant');
  },
};

const only = process.argv[2];
if (only) {
  if (!cases[only]) { console.error('unknown case ' + only); process.exit(2); }
  try {
    await cases[only]();
    console.log('PASS ' + only);
  } catch (e) {
    console.error('FAIL ' + only + ': ' + (e && e.message ? e.message : e));
    process.exit(1);
  }
} else {
  let failed = 0;
  for (const name of Object.keys(cases)) {
    const r = spawnSync(process.execPath, [
      '--import', new URL('./register.mjs', import.meta.url).pathname,
      fileURLToPath(import.meta.url), name,
    ], { encoding: 'utf8', timeout: 15000 });
    const lines = ((r.stdout || '') + (r.stderr || '')).trim().split('\n');
    const out = lines.find(l => /^(PASS|FAIL) /.test(l)) || lines[0];
    console.log(out || ('FAIL ' + name + ' (exit ' + r.status + ')'));
    if (r.status !== 0) failed++;
  }
  console.log(failed ? `${failed} case(s) FAILED` : 'ALL B1 STORAGE CASES PASS');
  process.exit(failed ? 1 : 0);
}
