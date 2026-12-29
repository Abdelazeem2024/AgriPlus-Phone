// Stubs for bare packages so storage.ts/capacitorDb.ts run without node_modules.
// The fake SQLite row lives on globalThis.__fakeDb and is set up per case:
//   { row: {json_blob, updated_at} | null, createCount, delayMs, failRun,
//     onQueryOnce: fn, executeSql: [], columns: ['id','json_blob','updated_at'],
//     queryDelayMs }
const fake = () => {
  const f = (globalThis.__fakeDb ||= {
  row: null, createCount: 0, delayMs: 0, failRun: false,
  onQueryOnce: null, executeSql: [], columns: ['id', 'json_blob', 'updated_at'],
  queryDelayMs: 0, sections: new Map(), sectionSnapshot: null,
  });
  if (!(f.sections instanceof Map)) f.sections = new Map();
  return f;
};
// Band B/U-08: أقسام تفاضلية — f.row بيفضل منظر مجمّع للحالات القديمة
function assembleRow(f) {
  const meta = f.sections.get('__meta__');
  if (!meta) return;
  try {
    const data = { ...(JSON.parse(meta.json_blob).rest || {}) };
    const shards = data.__sectionShards || {};
    delete data.__sectionShards;
    for (const [name, row] of f.sections) {
      if (name === '__meta__' || name.includes('@')) continue;
      data[name] = JSON.parse(row.json_blob);
    }
    for (const [key, count] of Object.entries(shards)) {
      data[key] = [];
      for (let i = 0; i < count; i++) {
        data[key].push(...JSON.parse(f.sections.get(`${key}@${i}`).json_blob));
      }
    }
    f.row = { json_blob: JSON.stringify(data), updated_at: meta.updated_at, write_token: meta.write_token };
  } catch { /* أقسام مشفرة في حالة ما: المنظر القديم يفضل */ }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

class FakeConn {
  async open() { if (fake().delayMs) await sleep(fake().delayMs); }
  async execute(sql) {
    fake().executeSql.push(String(sql));
    const f = fake();
    if (/BEGIN/i.test(sql)) f.sectionSnapshot = new Map(f.sections);
    if (/ROLLBACK/i.test(sql) && f.sectionSnapshot) { f.sections = f.sectionSnapshot; assembleRow(f); }
    if (/COMMIT/i.test(sql)) { f.sectionSnapshot = null; assembleRow(f); }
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
    if (/app_sections/i.test(sql)) {
      const values = [...fake().sections.entries()].map(([section, r]) => ({ section, ...r }));
      if (fake().onQueryOnce) { const fn = fake().onQueryOnce; fake().onQueryOnce = null; fn(fake()); }
      return { values };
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
    if (params.length >= 5 && f.row && /app_data/i.test(sql)) {
      const rowToken = String(f.row.write_token || '');
      const ok = rowToken
        ? rowToken === String(params[3] || '')
        : (!f.row.updated_at || String(f.row.updated_at) <= String(params[4] || ''));
      if (!ok) return { changes: { changes: 0, lastId: 1 } };
    }
    if (/app_sections/i.test(sql) && /INSERT/i.test(sql)) {
      f.sections.set(String(params[0]), {
        json_blob: params[1], updated_at: params[2],
        write_token: params[3] || '', section_hash: params[4] || ''
      });
      assembleRow(f);
      return { changes: { changes: 1, lastId: 1 } };
    }
    if (/app_sections/i.test(sql) && /DELETE/i.test(sql)) {
      f.sections.delete(String(params[0]));
      return { changes: { changes: 1, lastId: 1 } };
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
export function useEffect() {}
export function useState(init) { return [typeof init === 'function' ? init() : init, () => {}]; }
export function useContext() { return null; }
export function useCallback(fn) { return fn; }
export function useMemo(fn) { return fn(); }
export function useRef(init) { return { current: init }; }
export function createContext(def) { return { Provider: () => null, Consumer: () => null, _currentValue: def }; }
export default {};
