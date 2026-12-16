/**
 * بديل مصغّر لمكتبة better-sqlite3 مبني على node:sqlite المدمجة في Node،
 * حتى تعمل اختبارات electron/db.cjs في بيئة بلا مكتبات أصلية (native).
 * يستخدم فقط في الاختبارات، ولا يدخل في نسخة البرنامج.
 */
'use strict';
const { DatabaseSync } = require('node:sqlite');

function bindArgs(args) {
  if (args.length === 0) return [];
  if (args.length > 1) return args;
  const params = args[0];
  if (params === undefined) return [];
  if (Array.isArray(params)) return params;
  if (params === null || typeof params !== 'object') return [params];
  const out = {};
  for (const [k, v] of Object.entries(params)) out[k] = v === undefined ? null : v;
  return [out];
}

class Statement {
  constructor(db, sql) {
    this.sql = sql;
    this.stmt = db.prepare(sql);
  }
  run(...args) { return this.stmt.run(...bindArgs(args)); }
  get(...args) { return this.stmt.get(...bindArgs(args)); }
  all(...args) { return this.stmt.all(...bindArgs(args)); }
}

class Database {
  constructor(file) { this.db = new DatabaseSync(file); }
  pragma(text) { try { this.db.exec('PRAGMA ' + text); } catch { /* ignore */ } }
  exec(sql) { this.db.exec(sql); }
  prepare(sql) { return new Statement(this.db, sql); }
  transaction(fn) {
    return (...args) => {
      this.db.exec('BEGIN');
      try {
        const result = fn(...args);
        this.db.exec('COMMIT');
        return result;
      } catch (e) {
        try { this.db.exec('ROLLBACK'); } catch { /* ignore */ }
        throw e;
      }
    };
  }
  close() { this.db.close(); }
}

module.exports = Database;
