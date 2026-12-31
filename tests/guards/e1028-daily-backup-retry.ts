/** E1028: بند 15 — النسخ اليومي بلا كلمة أرباح: رفض مسمى بلا ملف،
 * وتنبيه، وإعادة محاولة في نفس الجلسة أول ما تتعيّن الكلمة، والملف
 * المكتوب غلاف auto يفك بكلمة الأرباح. المفتاح المستقل قرار مالك —
 * لا يُخترع هنا. حدود: قاعدة هاتف ونظام ملفات محاكيان، لا جهاز. */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, STORAGE_KEY, forceNativeForTest } from './lib/harness';
let n = 0; const ok = (v: any, l: string) => { n++; assert.ok(v, l); };
const eq = (a: any, b: any, l: string) => { n++; assert.strictEqual(a, b, `${l}: ${a} !== ${b}`); };
const now = new Date().toISOString();
const shop = makeData({ customers: [{ id: 'c1', name: 'عميل', openingBalance: 0, createdAt: now }] });
setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(shop) } });
await forceNativeForTest(true);
const { DatabaseSync } = await import('node:sqlite');
const simDb = new DatabaseSync(':memory:');
simDb.exec(`CREATE TABLE app_data (id INTEGER PRIMARY KEY CHECK (id = 1),
  json_blob TEXT NOT NULL, updated_at TEXT, write_token TEXT);`);
const capSim: any = await import('../../src/db/capacitorDb');
capSim.capacitorDbIo.getConnection = async () => ({
  query: async (sql: string) => ({ values: simDb.prepare(sql).all() }),
  run: async (sql: string, params: any[]) => ({ changes: { changes: simDb.prepare(sql).run(...params).changes } }),
  execute: async (sql: string) => { simDb.exec(sql); }
});
const alerts: string[] = [];
(globalThis as any).window.alert = (m: string) => alerts.push(String(m));
(globalThis as any).window.confirm = () => true;
const me: any = await import('../../src/lib/mobileExport');
const files = new Map<string, string>();
const writeOps: string[] = [];
me.mobileBackupFs.writeFile = async (o: any) => { writeOps.push('W'); files.set(o.path, o.data); };
me.mobileBackupFs.appendFile = async (o: any) => { writeOps.push('A'); files.set(o.path, (files.get(o.path) || '') + o.data); };
me.mobileBackupFs.readFile = async (o: any) => ({ data: files.get(o.path) || '' });
me.mobileBackupFs.readdir = async () => ({ files: [...files.keys()].map(p => ({ name: p.split('/').pop() })) });
me.mobileBackupFs.deleteFile = async (o: any) => { files.delete(o.path); };
me.mobileBackupFs.rename = async (o: any) => { writeOps.push('R'); files.set(o.to, files.get(o.from)); files.delete(o.from); };

const app = await renderApp();
await app.act(async () => { await new Promise(r => setTimeout(r, 400)); });
eq(files.size, 1, 'plain daily backup written without profits password (owner 2026-12-31)');
eq(alerts.filter(a => a.includes('اتحفظت عادية من غير كلمة مرور')).length, 1, 'plain notice shown once');
const env0: any = await import('../../src/lib/backupEnvelope');
const plainDecoded = await env0.decodeBackupEnvelope([...files.values()][0]);
eq(plainDecoded.header.kind, 'plain', 'plain envelope without password');
eq(JSON.parse(plainDecoded.innerJson).customers[0].name, 'عميل', 'plain backup carries full data');

// تعيين الكلمة في نفس الجلسة ⇒ إعادة محاولة فورية وملف مكتوب
const pw: any = await import('../../src/lib/password');
const hash = await pw.hashPassword('سر-المحل-123');
await app.act(async () => { app.ctx().updateSettings({ profitPassword: hash }); });
await app.act(async () => { await new Promise(r => setTimeout(r, 900)); });
eq(files.size, 1, 'backup written after password set in same session');
const [path, content] = [...files.entries()][0];
ok(path.startsWith('AgriPlus-Backups/backup-'), 'backup path: ' + path);
ok(writeOps.length >= 3 && writeOps[0] === 'W' && writeOps[writeOps.length - 1] === 'R',
  'written atomically in parts write+append+rename: ' + writeOps.join(''));
const env: any = await import('../../src/lib/backupEnvelope');
const decoded = await env.decodeBackupEnvelope(content, 'سر-المحل-123');
eq(decoded.header.kind, 'auto', 'auto envelope');
const inner = JSON.parse(decoded.innerJson);
eq(inner.customers[0].name, 'عميل', 'backup carries shop data');
ok(inner.integrityHash, 'backup fingerprint present');
// كلمة غلط لا تفك
let wrongFailed = false;
try { await env.decodeBackupEnvelope(content, 'غلط-123456'); } catch { wrongFailed = true; }
ok(wrongFailed, 'wrong password cannot decode daily backup');
await app.unmount();
console.log(`e1028-daily-backup-retry: ${n} checks PASS`);
process.exit(0);
