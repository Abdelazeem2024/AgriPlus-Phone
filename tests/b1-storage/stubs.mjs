// Stubs for bare packages so storage.ts/capacitorDb.ts run without node_modules.
// The fake SQLite row lives on globalThis.__fakeDb and is set up per case:
//   { row: {json_blob, updated_at} | null, createCount, delayMs, failRun,
//     onQueryOnce: fn, executeSql: [], columns: ['id','json_blob','updated_at'],
//     queryDelayMs }
const fake = () => (globalThis.__fakeDb ||= {
  row: null, createCount: 0, delayMs: 0, failRun: false,
  onQueryOnce: null, executeSql: [], columns: ['id', 'json_blob', 'updated_at'],
  queryDelayMs: 0,
});
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

class FakeConn {
  async open() { if (fake().delayMs) await sleep(fake().delayMs); }
  async execute(sql) {
    fake().executeSql.push(String(sql));
    if (/ALTER TABLE/i.test(sql) && /updated_at/i.test(sql) && !fake().columns.includes('updated_at')) {
      fake().columns.push('updated_at');
    }
    return { changes: { changes: 0, lastId: 0 } };
  }
  async query(sql) {
    if (fake().queryDelayMs) await sleep(fake().queryDelayMs);
    if (/PRAGMA\s+table_info/i.test(sql)) {
      return { values: fake().columns.map(name => ({ name })) };
    }
    const row = fake().row;
    const values = row ? [{ json_blob: row.json_blob, updated_at: row.updated_at, write_token: row.write_token || '' }] : [];
    if (fake().onQueryOnce) { const fn = fake().onQueryOnce; fake().onQueryOnce = null; fn(fake()); }
    return { values };
  }
  async run(sql, params = []) {
    if (fake().failRun) throw new Error('fake sqlite run failure');
    const f = fake();
    // Conditional upsert (U-040/M-038): params [json, updatedAt, mineToken, baselineToken, baselineISO]
    // WHERE (token = baselineToken) OR (token empty AND updated_at <= baselineISO)
    if (params.length >= 5 && f.row) {
      const rowToken = String(f.row.write_token || '');
      const ok = rowToken
        ? rowToken === String(params[3] || '')
        : (!f.row.updated_at || String(f.row.updated_at) <= String(params[4] || ''));
      if (!ok) return { changes: { changes: 0, lastId: 1 } };
    }
    f.row = { json_blob: params[0], updated_at: params[1], write_token: params[2] || '' };
    return { changes: { changes: 1, lastId: 1 } };
  }
}

export class SQLiteConnection {
  constructor() {}
  async checkConnectionsConsistency() { return { result: true }; }
  async isConnection() { return { result: false }; }
  async retrieveConnection() { return new FakeConn(); }
  async createConnection() {
    fake().createCount += 1;
    if (fake().delayMs) await sleep(fake().delayMs);
    return new FakeConn();
  }
  async addUpgradeStatement() {}
  async closeConnection() {}
}
export const CapacitorSQLite = {};
export const Capacitor = {
  isNativePlatform: () => globalThis.__fakeNative === true,
  getPlatform: () => (globalThis.__fakeNative ? 'android' : 'web'),
};
export function registerPlugin() {
  return new Proxy({}, { get: () => async () => { throw new Error('plugin stub'); } });
}
export const Device = { getId: async () => ({ identifier: 'test-device' }), getInfo: async () => ({}) };
export const Directory = { Data: 'DATA', Documents: 'DOCUMENTS' };
export const Encoding = { UTF8: 'utf8' };
export const Filesystem = {
  readFile: async () => { throw new Error('no file'); },
  writeFile: async () => ({}),
  deleteFile: async () => ({}),
  stat: async () => { throw new Error('no file'); },
};
export async function verifyAsync() { return false; }
export async function signAsync() { return new Uint8Array(64); }
export function clsx(...args) { return args.flat().filter(Boolean).join(' '); }
export function twMerge(...args) { return args.flat().filter(Boolean).join(' '); }
export default {};
