/**
 * E56: نسخة ما قبل الهجرة تحتوي البيانات حتى لو كانت في WAL ولم تُدمج.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { loadDb } from './lib/dbload';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-wal-'));
const dataDir = path.join(tmp, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const dbPath = path.join(dataDir, 'agri-plus.db');

// قاعدة قديمة: هجرة 1 مسجَّلة، وصف عميل لسه في WAL (الاتصال مفتوح)
const conn = new DatabaseSync(dbPath);
conn.exec('PRAGMA journal_mode = WAL');
conn.exec(`CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);`);
conn.exec(`CREATE TABLE customers (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);`);
conn.exec(`CREATE TABLE stock_movements (id TEXT PRIMARY KEY, product_id TEXT, product_name TEXT, type TEXT, quantity REAL, reference TEXT, date TEXT, notes TEXT);`);
conn.exec(`CREATE TABLE audit_logs (id TEXT PRIMARY KEY, action TEXT, entity TEXT, entity_id TEXT, details TEXT, timestamp TEXT);`);
conn.prepare('INSERT INTO schema_migrations VALUES (1, ?, ?)').run('baseline_columns', '2026-01-01');
conn.prepare('INSERT INTO customers VALUES (?, ?, ?, ?)').run('c1', 'عميل في WAL', '2026-01-01', '2026-01-01');
// لا نغلق الاتصال: البيانات في -wal
const mainSizeBefore = fs.statSync(dbPath).size;

const { db } = loadDb({ userData: tmp });
db.initDatabase();
const backupPath = `${dbPath}.pre-migration-1`;
assert.ok(fs.existsSync(backupPath), 'لازم نسخة قبل الهجرة');
const backup = new DatabaseSync(backupPath);
const count = backup.prepare('SELECT COUNT(*) AS n FROM customers').get().n;
backup.close();
assert.strictEqual(count, 1, 'النسخة لازم تحتوي بيانات WAL (حجم الملف الرئيسي قبل: ' + mainSizeBefore + ')');
conn.close();
console.log('PASS E56: نسخة الهجرة تحتوي بيانات WAL');
