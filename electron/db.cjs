/**
 * Agri Plus - SQLite Database (better-sqlite3)
 * Runs in Electron Main Process only.
 */
let Database;
try {
  Database = require('better-sqlite3');
} catch (e) {
  console.error('better-sqlite3 load failed:', e.message);
  Database = null;
}
const path = require('path');
const fs = require('fs');
const { app } = require('electron');
const licenseMod = require('./license.cjs');
const integrityMod = require('./integrity.cjs');

let db = null;

/**
 * D-18 (r41، عيب مقيس): رسالة رفض الحفظ كانت معرَّفة في `src/lib/saveBaseline.ts`
 * بس، وملف `.cjs` مش بيستورد TS. فالتعبير `error: SAVE_REFUSED_MESSAGE` كان بيرمي
 * `ReferenceError` **قبل** ما الـ`return` ينفّذ، و`catch {}` الفاضي اللي بعده كان
 * بياكله، والكود بيكمّل ويكتب النسخة القديمة فوق الأحدث — ويرجّع `{success:true}`.
 * يعني «نجاح كاذب» فوق مسح صامت. النص هنا منقول حرفياً من الملف المشترك،
 * والحارس e345 بينفّذ الحفظ على SQLite حقيقي ويتأكد إن القرص ما اتغيّرش.
 */
const TAMPERED_REFUSED_MESSAGE =
  'الحفظ متوقف — قاعدة البيانات اتغيّرت من برّه (مش من البرنامج)، والأرقام اللي على الشاشة مش مضمونة. '
  + 'عشان ترجّع الحفظ: افتح «الإعدادات ← استيراد نسخة احتياطية» واختار آخر نسخة سليمة — الاستيراد بيرجّع الحفظ. '
  + 'مفيش حاجة بتتمسح: البيانات الحالية على الشاشة والنسخ الاحتياطية محفوظة.';

const SAVE_REFUSED_MESSAGE =
  'النسخة على القرص أحدث من النسخة اللي فتحتها — الحفظ اتوقف عشان ما ندهسش شغل حد تاني. '
  + 'الشغل اللي عملته لسه في الشاشة: اقفل البرنامج وافتحه تاني عشان تشتغل على الأحدث، وبعدها سجّل اللي فات.';

// نفس مجلد الهوية اللي main.cjs بيستخدمه — معرّف الجهاز وسجل التفعيل
/**
 * إلغاء التفعيل: تصفير صف الترخيص في القاعدة + مسح سجل التفعيل.
 * مسار صريح بس — الحفظ العادي مايمسحش كوداً محفوظاً (شوف effectiveCode).
 */
function clearLicense() {
  // نقطة الدخول في الملف ده هي initDatabase() — مش getDb() (دي في main.cjs).
  const database = initDatabase();
  database.prepare("UPDATE license SET activated=0, type='trial', machine_id=NULL, expires_at=NULL, activated_at=NULL, license_code='' WHERE id=1").run();
  licenseMod.clearActivation(deviceDir());
  return { success: true };
}

function deviceDir() {
  try {
    const mw = licenseMod.machineWideDir();
    if (mw) { fs.mkdirSync(mw, { recursive: true }); return mw; }
  } catch (_) { /* نكمل بالمكان القديم */ }
  try { return app.getPath('documents'); } catch (_) { return app.getPath('userData'); }
}

function getDbPath() {
  const userData = app.getPath('userData');
  const dir = path.join(userData, 'data');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'agri-plus.db');
}


/**
 * EXP-01 (عيب ٨ مراجعة مستقلة): حقول كيان مستقبلية/غير معروفة لا تضيع في
 * التخطيط العلائقي. كل جدول كيان له `extra_json`: الحقول اللي مالهاش عمود
 * معروف بتتخزن JSON خام وترجع مدموجة عند التحميل (المعروف يكسب عند التعارض،
 * لأنه العمود الحي). ده بيحفظ كمان حقول معروفة حاليًا بلا عمود
 * (openingBalanceDate، overpaidGap على الفاتورة، source/openingSettlement
 * على التحصيل، requestId/restoredLayerQtyByProduct على المرتجع…).
 * استثناء مقصود: حقول `license` غير المعروفة لا تُحفظ خامًا — الترخيص
 * يُعاد التحقق منه من الكود، وحفظ علم تفعيل خام من ملف كان هيبقى باب تزوير.
 */
const ENTITY_KNOWN_KEYS = {
  customers: ['id', 'name', 'phone', 'address', 'region', 'notes', 'status', 'representativeId', 'openingBalance', 'active', 'createdAt', 'updatedAt'],
  representatives: ['id', 'name', 'phone', 'company', 'region', 'notes', 'active', 'createdAt', 'updatedAt'],
  products: ['id', 'name', 'tradeName', 'activeIngredient', 'concentration', 'company', 'unit', 'purchasePrice', 'salePrice', 'minStock', 'currentStock', 'category', 'notes', 'active', 'createdAt', 'updatedAt'],
  invoices: ['id', 'number', 'customerId', 'customerName', 'items', 'subtotal', 'discount', 'total', 'notes', 'date', 'createdAt', 'updatedAt'],
  collections: ['id', 'invoiceId', 'customerId', 'customerName', 'amount', 'date', 'notes', 'batchId', 'createdAt'],
  returns: ['id', 'invoiceId', 'customerId', 'customerName', 'items', 'total', 'totalCost', 'refundAmount', 'date', 'notes', 'createdAt', 'cancelledAt', 'cancelReason', 'cashRefundOutstanding'],
  stockReceipts: ['id', 'representativeId', 'representativeName', 'items', 'totalValue', 'paidAmount', 'date', 'notes', 'createdAt', 'overpaidGap', 'costUnknownQty'],
  representativeReturns: ['id', 'representativeId', 'representativeName', 'items', 'totalValue', 'date', 'notes', 'costUnknownQty', 'createdAt'],
  payments: ['id', 'receiptId', 'representativeId', 'representativeName', 'amount', 'date', 'notes', 'kind', 'createdAt'],
  stockMovements: ['id', 'productId', 'productName', 'type', 'quantity', 'reference', 'date', 'notes', 'direction', 'createdAt'],
  openingStockDocs: ['id', 'number', 'date', 'createdBy', 'status', 'entryMode', 'lines', 'adjustments', 'notes', 'approvedAt', 'cancelledAt', 'approvedValue', 'approvedUnknownLines', 'createdAt'],
  inventoryLayers: ['id', 'productId', 'quantity', 'unitCost', 'receiptId', 'date', 'costUnknown', 'originReceiptId', 'sourceLineIndex'],
  auditLogs: ['id', 'action', 'entity', 'entityId', 'details', 'timestamp', 'amount', 'party', 'direction', 'effectDate']
};
const UNSAFE_EXTRA_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
function extraJsonOf(section, row) {
  if (!row || typeof row !== 'object') return '';
  const known = new Set(ENTITY_KNOWN_KEYS[section] || []);
  const extra = {};
  for (const [k, v] of Object.entries(row)) {
    if (known.has(k) || UNSAFE_EXTRA_KEYS.has(k) || v === undefined) continue;
    extra[k] = v;
  }
  return Object.keys(extra).length ? JSON.stringify(extra) : '';
}
function withExtra(mapped, extraJson) {
  if (!extraJson) return mapped;
  try {
    const extra = JSON.parse(extraJson);
    if (!extra || typeof extra !== 'object' || Array.isArray(extra)) return mapped;
    for (const k of UNSAFE_EXTRA_KEYS) delete extra[k];
    return { ...extra, ...mapped };
  } catch (_) { return mapped; }
}
/** مفاتيح علوية معروفة — أي مفتاح غيرها (قسم/حقل مستقبلي) يتحفظ خامًا في meta */
const KNOWN_TOP_KEYS = new Set([
  ...Object.keys(ENTITY_KNOWN_KEYS), 'settings', 'license', 'trialStart',
  'trialPeriodDays', 'savedAt', 'schemaVersion', 'revision', 'integrity',
  'integrityHash', 'deviceState'
]);
function extraTopOf(data) {
  const extra = {};
  for (const [k, v] of Object.entries(data || {})) {
    if (KNOWN_TOP_KEYS.has(k) || UNSAFE_EXTRA_KEYS.has(k) || v === undefined) continue;
    extra[k] = v;
  }
  return extra;
}
function metaGet(database, key) {
  try { return database.prepare('SELECT value FROM meta WHERE key = ?').get(key)?.value ?? null; }
  catch (_) { return null; }
}
function metaSet(database, key, value) {
  database.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(key, value);
}
function parseMetaJson(raw) {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch (_) { return null; }
}
/**
 * بصمة التصدير الشاملة — نفس الصيغة القانونية في src/lib/dataIntegrity.ts
 * بالحرف (مفاتيح مرتبة، بلا integrityHash/savedAt، SHA-256 UTF-8 قياسي)،
 * فملف اليومية من العملية الرئيسية يعدّي verifyIntegrity في الواجهة زي
 * ملف التصدير اليدوي بالضبط، وdeviceState داخل البصمة.
 */
function canonicalExportJson(value) {
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const out = {};
      for (const k of Object.keys(v).sort()) {
        if (k === 'integrityHash' || k === 'savedAt') continue;
        out[k] = walk(v[k]);
      }
      return out;
    }
    return v;
  };
  return JSON.stringify(walk(value));
}
function computeExportIntegrityHash(data) {
  return require('crypto').createHash('sha256').update(canonicalExportJson(data), 'utf8').digest('hex');
}

const ALL_MIGRATIONS = [
  {
    version: 1,
    name: 'baseline_columns',
    up: (database) => {
      const ensureCol = (sql) => { try { database.exec(sql); } catch (_) { /* العمود موجود */ } };
      ensureCol('ALTER TABLE stock_receipts ADD COLUMN total_value REAL DEFAULT 0');
      ensureCol('ALTER TABLE stock_receipts ADD COLUMN paid_amount REAL DEFAULT 0');
      ensureCol('ALTER TABLE representatives ADD COLUMN company TEXT DEFAULT ""');
      ensureCol('ALTER TABLE customers ADD COLUMN opening_balance REAL DEFAULT 0');
      ensureCol('ALTER TABLE returns ADD COLUMN total_cost REAL DEFAULT 0');
      ensureCol('ALTER TABLE license ADD COLUMN license_code TEXT DEFAULT ""');
      ensureCol('ALTER TABLE collections ADD COLUMN invoice_id TEXT DEFAULT ""');
    }
  },
  {
    version: 6,
    name: 'stock_receipts_total_value_backfill',
    up: (database) => {
      // نسخة 1.6 ماكانتش بتخزّن إجمالي فاتورة الشراء، فبتيجي 0 بعد الترقية
      // وصاحب المحل يفتح فاتورة قديمة يلاقي إجماليها صفر. بنستنتجه من بنودها
      // المخزَّنة — من غير ما نخترع حاجة: الإجمالي المخزَّن (لو موجود وغير صفر)
      // مايتلمسش، والفاتورة اللي مالهاش بنود تفضل زي ما هي.
      let derived = 0;
      try {
        const rows = database.prepare("SELECT id, items_json FROM stock_receipts WHERE total_value IS NULL OR total_value = 0").all();
        const upd = database.prepare('UPDATE stock_receipts SET total_value = ? WHERE id = ?');
        for (const r of rows) {
          let items = [];
          try { items = JSON.parse(r.items_json || '[]'); } catch { items = []; }
          if (!Array.isArray(items) || items.length === 0) continue;
          // E97: البرنامج بيكتب بنود فاتورة الشراء كـ {quantity, unitCost} —
          // وده الحقل اللي الاستنتاج كان بيغفله تماماً، فالإجمالي كان بيفضل صفر
          // على البيانات الحقيقية. الترتيب: total لو موجود، وإلا unitPrice/price،
          // وإلا unitCost (الشكل اللي addStockReceipt بيكتبه فعلاً).
          const sum = items.reduce((acc, it) => {
            const t = Number(it && it.total);
            if (Number.isFinite(t) && t !== 0) return acc + t;
            const q = Number(it && it.quantity);
            if (!Number.isFinite(q)) return acc;
            const unit = it && it.unitPrice != null ? it.unitPrice
              : it && it.price != null ? it.price
                : it && it.unitCost != null ? it.unitCost : null;
            const pr = Number(unit);
            return Number.isFinite(pr) ? acc + q * pr : acc;
          }, 0);
          if (sum > 0) { upd.run(Math.round(sum * 100) / 100, r.id); derived++; }
        }
      } catch (e) {
        console.error('[migration 6] backfill failed', e && e.message);
      }
      console.log(`[migration 6] إجماليات فواتير الشراء المستنتجة من البنود: ${derived}`);
    }
  },
  {
    version: 5,
    name: 'returns_refund_amount',
    up: (database) => {
      // المبلغ المسترد نقداً للعميل (E24). قبل كده كان في الذاكرة بس، فكان
      // بيضيع بعد أول إعادة تشغيل ورصيد العميل ينزل غلط.
      try { database.exec('ALTER TABLE returns ADD COLUMN refund_amount REAL DEFAULT 0'); } catch (_) { /* موجود */ }
    }
  },
  {
    version: 4,
    name: 'payments_receipt_id',
    up: (database) => {
      try { database.exec('ALTER TABLE payments ADD COLUMN receipt_id TEXT DEFAULT ""'); } catch (_) { /* موجود */ }
      // تعبئة لمرة واحدة: نربط السدادات القديمة باستلامها بالنص المطبَّع
      // (تشذيب + دمج المسافات)، وماكانش قاطعاً يفضل بلا ربط ويتعدّ.
      const norm = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
      try {
        const receipts = database.prepare('SELECT id FROM stock_receipts').all();
        const byNote = new Map();
        for (const r of receipts) {
          const key = norm('سداد مع فاتورة استلام ' + String(r.id || '').slice(0, 8));
          if (!byNote.has(key)) byNote.set(key, []);
          byNote.get(key).push(r.id);
        }
        const rows = database.prepare(`SELECT id, notes FROM payments WHERE (receipt_id IS NULL OR receipt_id = '') AND notes LIKE '%سداد مع فاتورة استلام%'`).all();
        const upd = database.prepare('UPDATE payments SET receipt_id = ? WHERE id = ?');
        let linked = 0, ambiguous = 0;
        for (const p of rows) {
          const hits = byNote.get(norm(p.notes)) || [];
          if (hits.length === 1) { upd.run(hits[0], p.id); linked++; }
          else if (hits.length > 1) ambiguous++;
        }
        console.log(`[migration 4] payments linked: ${linked}, ambiguous: ${ambiguous}, untouched: ${rows.length - linked - ambiguous}`);
      } catch (e) {
        console.error('[migration 4] payment backfill failed', e && e.message);
      }
    }
  },
  {
    version: 3,
    name: 'stock_movements_created_at',
    up: (database) => {
      try { database.exec('ALTER TABLE stock_movements ADD COLUMN created_at TEXT DEFAULT ""'); } catch (_) { /* موجود */ }
    }
  },
  {
    version: 2,
    name: 'history_indexes',
    up: (database) => {
      database.exec('CREATE INDEX IF NOT EXISTS idx_stock_movements_date ON stock_movements(date)');
      database.exec('CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON audit_logs(timestamp)');
    }
  }
];

function runMigrations(database, migrationsOverride) {
  const MIGRATIONS = migrationsOverride || ALL_MIGRATIONS;
  database.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL
  );`);
  const current = database.prepare('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations').get().v || 0;
  // U-042: المعلّقة = اللي مش متسجلة مطبقة، مش «أكبر من الأعلى» — هجرة
  // اتضافت لاحقًا برقم أقل من الأعلى (أو فجوة من فشل قديم) كانت ما بتشتغلش
  // للأبد بصمت. التسجيل لكل إصدار هو الحقيقة، والتشغيل idempotent.
  const applied = new Set(database.prepare('SELECT version FROM schema_migrations').all().map(r => r.version));
  const pending = MIGRATIONS.filter(m => !applied.has(m.version)).sort((a, b) => a.version - b.version);
  if (!pending.length) return current;
  try {
    const dbPath = getDbPath();
    // قاعدة البيانات في وضع WAL: البيانات الحديثة قد تكون في ملف -wal ولم
    // تُدمج في الملف الرئيسي بعد. ندمجها قبل النسخة، وإلا تطلع نسخة فاضية.
    try { database.pragma('wal_checkpoint(TRUNCATE)'); } catch (_) { /* ignore */ }
    if (fs.existsSync(dbPath) && fs.statSync(dbPath).size > 0) {
      fs.copyFileSync(dbPath, `${dbPath}.pre-migration-${current}`);
    }
    // U-039/U-042: نسخ ما قبل الهجرة كانت بتتراكم بلا سقف — أحدث ٣ بس
    // (بنفس بادئة ملفاتنا حصرًا، وأحدث نسخة لا تُمس).
    try {
      const dir = path.dirname(dbPath);
      const baseName = path.basename(dbPath) + '.pre-migration-';
      const ours = fs.readdirSync(dir)
        .filter(f => f.startsWith(baseName))
        .map(f => ({ full: path.join(dir, f), mtime: fs.statSync(path.join(dir, f)).mtimeMs }))
        .sort((a, b) => b.mtime - a.mtime);
      for (const extra of ours.slice(3)) {
        try { fs.unlinkSync(extra.full); } catch (_) { /* مقفول */ }
      }
    } catch (_) { /* التقليم مش شرط الهجرة */ }
  } catch (e) {
    // AGP-091 (r56): فشل النسخة كان بيتكتب في الكونسول والهجرة بتكمّل. الهجرة
    // بتعدّل بيانات، ومن غير نسخة مفيش طريق رجوع — فبقت **شرط**: مفيش نسخة
    // ⇒ مفيش هجرة، والرسالة للمستخدم.
    console.error('تعذّر أخذ نسخة قبل الهجرة:', e.message);
    return { blocked: true, message: 'تعذّر أخذ نسخة احتياطية قبل تحديث قاعدة البيانات: ' + e.message };
  }
  // D-16 (r49): الهجرة اللي خطوتها بتفشل **ما تتسجّلش مطبقة**، والإصدار مايتقدّمش.
  // المقاس على r48: خطوات فشلت وطبع الفشل، ورغم كده `schema_migrations` وصلت
  // الإصدار ٦ — يعني هجرة بتعدّل بيانات (زي ربط الدفعات) تفشل وتتسجّل «تمّت»،
  // والبيانات تفضل مش مترابطة للأبد والمحل مش يعرف.
  let lastApplied = current;
  const failures = [];
  for (const m of pending) {
    try {
      database.transaction(() => {
        m.up(database);
        database.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
          .run(m.version, m.name, new Date().toISOString());
      })();
      lastApplied = Math.max(lastApplied, m.version);
      // نجاح بعد فشل قديم: سجل الفشل بيتصفّر عشان ما يفضلش تحذير كاذب
      try {
        database.exec('CREATE TABLE IF NOT EXISTS migration_failures (version INTEGER PRIMARY KEY, name TEXT, message TEXT, at TEXT)');
        database.prepare('DELETE FROM migration_failures WHERE version = ?').run(m.version);
      } catch (_) { /* ما يوقفش التشغيل */ }
    } catch (e) {
      const message = (e && e.message) ? String(e.message) : String(e);
      console.error(`فشل الهجرة ${m.version} (${m.name}): ${message}`);
      failures.push({ version: m.version, name: m.name, message });
      try {
        database.exec('CREATE TABLE IF NOT EXISTS migration_failures (version INTEGER PRIMARY KEY, name TEXT, message TEXT, at TEXT)');
        database.prepare('INSERT OR REPLACE INTO migration_failures (version, name, message, at) VALUES (?, ?, ?, ?)')
          .run(m.version, m.name, message, new Date().toISOString());
      } catch (_) { /* ما يوقفش التشغيل */ }
      break;
    }
  }
  lastMigrationFailure = failures.length ? failures[failures.length - 1] : null;
  if (failures.length) {
    console.error(`هجرات قاعدة البيانات: اتوقفت عند الإصدار ${lastApplied} — ${failures.length} هجرة فشلت وهتتعاد في التشغيل الجاي`);
  } else {
    console.log(`هجرات قاعدة البيانات: اشتغلت ${pending.length} هجرة حتى الإصدار ${lastApplied}`);
  }
  return lastApplied;
}

/** آخر هجرة فشلت (null لو كله تمام) — الواجهة بتقراها وتعرض تحذير للمحل */
let lastMigrationFailure = null;
function getMigrationFailure() { return lastMigrationFailure; }

function initDatabase() {
  if (!Database) {
    throw new Error('SQLite unavailable');
  }
  if (db) return db;
  const dbPath = getDbPath();
  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  // Migrations for existing user databases
  // D-18: ترحيل بيفشل بصمت = عمود ناقص يبان بعدين كخطأ حفظ غامض. بنسجّل.
  const migrate = (sql) => { try { db.exec(sql); } catch (e) {
    // عمود موجود/جدول لسه هيتخلق بـCREATE تحت: مش فشل ولا ضوضاء كل إقلاع
    if (!/duplicate column|no such table/i.test(String(e && e.message))) {
      console.error('ترحيل فشل:', sql.slice(0, 80), '—', e && e.message);
    }
  } };
  migrate('ALTER TABLE representatives ADD COLUMN company TEXT DEFAULT ""');
  migrate('ALTER TABLE stock_receipts ADD COLUMN paid_amount REAL DEFAULT 0');
  migrate('ALTER TABLE stock_receipts ADD COLUMN total_value REAL DEFAULT 0');
  migrate('ALTER TABLE customers ADD COLUMN opening_balance REAL DEFAULT 0');
  migrate('ALTER TABLE returns ADD COLUMN total_cost REAL DEFAULT 0');
  // D-01: إلغاء المرتجع والكاش غير المسترد والدفعة الزيادة — ماكانوش في المخطط،
  // فكانوا بيضيعوا عند كل إعادة تشغيل على سطح المكتب.
  migrate('ALTER TABLE returns ADD COLUMN cancelled_at TEXT DEFAULT ""');
  migrate('ALTER TABLE returns ADD COLUMN cancel_reason TEXT DEFAULT ""');
  migrate('ALTER TABLE returns ADD COLUMN cash_refund_outstanding REAL DEFAULT 0');
  migrate('ALTER TABLE stock_receipts ADD COLUMN overpaid_gap REAL DEFAULT 0');
  migrate('ALTER TABLE stock_receipts ADD COLUMN cost_unknown_qty REAL DEFAULT 0');
  // EXP-01: حقول كانت بتضيع في قاعدة سطح المكتب عند كل حفظ/إعادة تشغيل —
  // تصدير الكمبيوتر ناقص عن الهاتف (مجهول تكلفة مرتجع المندوب، مصدر طبقة
  // التكلفة، نوع دفعة المندوب مكافأة/خصم، مبلغ/طرف/اتجاه التدقيق، إعدادات
  // إضافية زي كود الدعوة وقفل PIN، وحالة إيقاف الصنف/العميل/المندوب).
  migrate('ALTER TABLE customers ADD COLUMN active INTEGER DEFAULT 1');
  migrate('ALTER TABLE representatives ADD COLUMN active INTEGER DEFAULT 1');
  migrate('ALTER TABLE products ADD COLUMN active INTEGER DEFAULT 1');
  migrate('ALTER TABLE collections ADD COLUMN batch_id TEXT DEFAULT ""');
  migrate('ALTER TABLE representative_returns ADD COLUMN cost_unknown_qty REAL DEFAULT 0');
  migrate('ALTER TABLE payments ADD COLUMN kind TEXT DEFAULT ""');
  migrate('ALTER TABLE stock_movements ADD COLUMN direction TEXT DEFAULT ""');
  migrate('ALTER TABLE audit_logs ADD COLUMN amount REAL');
  migrate('ALTER TABLE audit_logs ADD COLUMN party TEXT DEFAULT ""');
  migrate('ALTER TABLE audit_logs ADD COLUMN direction TEXT DEFAULT ""');
  migrate('ALTER TABLE audit_logs ADD COLUMN effect_date TEXT DEFAULT ""');
  migrate('ALTER TABLE inventory_layers ADD COLUMN cost_unknown INTEGER DEFAULT 0');
  migrate('ALTER TABLE inventory_layers ADD COLUMN origin_receipt_id TEXT DEFAULT ""');
  migrate('ALTER TABLE inventory_layers ADD COLUMN source_line_index INTEGER');
  migrate('ALTER TABLE settings ADD COLUMN extra_json TEXT DEFAULT ""');
  // EXP-01: extra_json عام لكل جدول كيان — حقول مستقبلية/بلا عمود لا تضيع
  for (const t of ['customers', 'representatives', 'products', 'invoices', 'collections',
    'returns', 'stock_receipts', 'representative_returns', 'payments', 'stock_movements',
    'opening_stock_docs', 'inventory_layers', 'audit_logs']) {
    migrate(`ALTER TABLE ${t} ADD COLUMN extra_json TEXT DEFAULT ""`);
  }


  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      address TEXT DEFAULT '',
      region TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      status TEXT DEFAULT 'active',
      representative_id TEXT,
      opening_balance REAL DEFAULT 0,
      active INTEGER DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      extra_json TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS representatives (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      company TEXT DEFAULT '',
      region TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      active INTEGER DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      extra_json TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      trade_name TEXT DEFAULT '',
      active_ingredient TEXT DEFAULT '',
      concentration TEXT DEFAULT '',
      company TEXT DEFAULT '',
      unit TEXT DEFAULT 'عبوة',
      purchase_price REAL DEFAULT 0,
      sale_price REAL DEFAULT 0,
      min_stock REAL DEFAULT 0,
      current_stock REAL DEFAULT 0,
      category TEXT DEFAULT 'insecticide',
      notes TEXT DEFAULT '',
      active INTEGER DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      extra_json TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id TEXT PRIMARY KEY,
      number TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      items_json TEXT NOT NULL,
      subtotal REAL DEFAULT 0,
      discount REAL DEFAULT 0,
      total REAL DEFAULT 0,
      notes TEXT DEFAULT '',
      date TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      extra_json TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS collections (
      id TEXT PRIMARY KEY,
      invoice_id TEXT DEFAULT '',
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      amount REAL NOT NULL,
      date TEXT NOT NULL,
      notes TEXT DEFAULT '',
      batch_id TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      extra_json TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS returns (
      id TEXT PRIMARY KEY,
      invoice_id TEXT DEFAULT '',
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      items_json TEXT NOT NULL,
      total REAL DEFAULT 0,
      total_cost REAL DEFAULT 0,
      refund_amount REAL DEFAULT 0,
      date TEXT NOT NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      -- D-01 (المراجع): الأعمدة دي ماكانتش موجودة، فإلغاء المرتجع والكاش غير
      -- المسترد كانوا بيضيعوا عند كل إعادة تشغيل على سطح المكتب.
      cancelled_at TEXT DEFAULT '',
      cancel_reason TEXT DEFAULT '',
      cash_refund_outstanding REAL DEFAULT 0,
      extra_json TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS stock_receipts (
      id TEXT PRIMARY KEY,
      representative_id TEXT NOT NULL,
      representative_name TEXT NOT NULL,
      items_json TEXT NOT NULL,
      total_value REAL DEFAULT 0,
      paid_amount REAL DEFAULT 0,
      date TEXT NOT NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      overpaid_gap REAL DEFAULT 0,
      cost_unknown_qty REAL DEFAULT 0,
      extra_json TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS representative_returns (
      id TEXT PRIMARY KEY,
      representative_id TEXT NOT NULL,
      representative_name TEXT NOT NULL,
      items_json TEXT NOT NULL,
      total_value REAL DEFAULT 0,
      paid_amount REAL DEFAULT 0,
      date TEXT NOT NULL,
      notes TEXT DEFAULT '',
      cost_unknown_qty REAL DEFAULT 0,
      created_at TEXT NOT NULL,
      extra_json TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      receipt_id TEXT DEFAULT '',
      representative_id TEXT NOT NULL,
      representative_name TEXT NOT NULL,
      amount REAL NOT NULL,
      date TEXT NOT NULL,
      notes TEXT DEFAULT '',
      kind TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      extra_json TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      type TEXT NOT NULL,
      quantity REAL NOT NULL,
      reference TEXT DEFAULT '',
      date TEXT NOT NULL,
      notes TEXT DEFAULT '',
      direction TEXT DEFAULT '',
      created_at TEXT DEFAULT '',
      extra_json TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      name TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      address TEXT DEFAULT '',
      logo TEXT DEFAULT '',
      currency TEXT DEFAULT 'ج.م',
      profit_password TEXT DEFAULT '',
      trial_period_days INTEGER,
      extra_json TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS license (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      activated INTEGER DEFAULT 0,
      type TEXT DEFAULT 'trial',
      machine_id TEXT DEFAULT '',
      expires_at TEXT,
      activated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS opening_stock_docs (
      id TEXT PRIMARY KEY,
      number TEXT NOT NULL,
      date TEXT NOT NULL,
      created_by TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft',
      entry_mode TEXT DEFAULT 'manual',
      lines_json TEXT NOT NULL,
      adjustments_json TEXT DEFAULT '[]',
      notes TEXT DEFAULT '',
      approved_at TEXT DEFAULT '',
      cancelled_at TEXT DEFAULT '',
      approved_value REAL DEFAULT 0,
      approved_unknown_lines INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      extra_json TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS inventory_layers (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit_cost REAL NOT NULL,
      receipt_id TEXT NOT NULL,
      date TEXT NOT NULL,
      cost_unknown INTEGER DEFAULT 0,
      origin_receipt_id TEXT DEFAULT '',
      source_line_index INTEGER,
      extra_json TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      action TEXT NOT NULL,
      entity TEXT NOT NULL,
      entity_id TEXT DEFAULT '',
      details TEXT DEFAULT '',
      timestamp TEXT NOT NULL,
      amount REAL,
      party TEXT DEFAULT '',
      direction TEXT DEFAULT '',
      effect_date TEXT DEFAULT '',
      extra_json TEXT DEFAULT ''
    );

    INSERT OR IGNORE INTO settings (id, name, currency, profit_password) VALUES (1, 'شركة المبيدات الزراعية', 'ج.م', '');
    INSERT OR IGNORE INTO license (id, activated, type) VALUES (1, 0, 'trial');
    INSERT OR IGNORE INTO meta (key, value) VALUES ('trial_start', datetime('now'));
  `);
  // D-14: قاعدة قديمة بلا عمود مدة التجربة ⇒ نضيفه مرة واحدة
  try {
    const cols = db.prepare('PRAGMA table_info(settings)').all().map(c => c.name);
    if (!cols.includes('trial_period_days')) db.exec('ALTER TABLE settings ADD COLUMN trial_period_days INTEGER');
  } catch (_) { /* القاعدة جديدة والعمود موجود */ }

  // E56: هجرات مرقّمة تعمل مرة واحدة لكل إصدار، مع نسخة من الملف قبل الهجرة
  const migrationResult = runMigrations(db);
  // AGP-091: مفيش نسخة احتياطية ⇒ الهجرة محجوبة. الفتح بيكمّل على المخطط القديم
  // (مفيش بيانات بتتغيّر)، والفشل بيظهر للمستخدم من مسار الحفظ/التشخيص.
  if (migrationResult && migrationResult.blocked) {
    console.error('الهجرة محجوبة:', migrationResult.message);
    try { db.__migrationBlocked = migrationResult.message; } catch (_) { /* ignore */ }
  }
  backfillCollectionInvoiceIds(db);
  // كود التفعيل الكامل الموقَّع رقمياً — هذا هو مصدر الحقيقة الوحيد لصلاحية
  // الترخيص (يُعاد التحقق من توقيعه في كل إقلاع)، وليس عمود activated وحده
  // الذي يمكن لأي شخص فتح ملف SQLite وتعديله يدوياً بدون أي كود صالح
  // (العمود نفسه بيتضاف في الهجرة رقم 1)

  return db;
}

/**
 * ترقية لمرة واحدة: تحصيلات قديمة اتكتبت قبل وجود عمود invoice_id.
 * نربطها فقط لو الملاحظة بتبدأ بالنص القديم بالحرف ورقم الفاتورة يطابق
 * فاتورة واحدة بنفس العميل. أي حالة غير قاطعة تتسجّل ولا تُخمَّن.
 */
function backfillCollectionInvoiceIds(database) {
  try {
    const rows = database.prepare("SELECT id, customer_id, notes FROM collections WHERE invoice_id IS NULL OR invoice_id = ''").all();
    if (!rows.length) return;
    let linked = 0;
    let ambiguous = 0;
    const setInvoice = database.prepare('UPDATE collections SET invoice_id = ? WHERE id = ?');
    for (const r of rows) {
      const match = /^تحصيل مع فاتورة البيع (\S+)/.exec(r.notes || '');
      if (!match) continue;
      const candidates = database.prepare('SELECT id FROM invoices WHERE number = ? AND customer_id = ?').all(match[1], r.customer_id);
      if (candidates.length === 1) {
        setInvoice.run(candidates[0].id, r.id);
        linked += 1;
      } else {
        ambiguous += 1;
      }
    }
    if (linked || ambiguous) {
      console.log(`ربط تحصيلات قديمة: ${linked} اتربطوا بفاتورتهم، ${ambiguous} حالة غير قاطعة لم تُربط.`);
    }
  } catch (e) {
    console.error('تعذّر ربط التحصيلات القديمة:', e.message);
  }
}

function rowToCustomer(r) {
  return withExtra({
    id: r.id, name: r.name, phone: r.phone || '', address: r.address || '',
    region: r.region || '', notes: r.notes || '', status: r.status || 'active',
    representativeId: r.representative_id || undefined,
    openingBalance: r.opening_balance || 0,
    active: r.active == null ? undefined : !!r.active,
    createdAt: r.created_at, updatedAt: r.updated_at
  }, r.extra_json);
}

function rowToRep(r) {
  return withExtra({
    id: r.id, name: r.name, phone: r.phone || '', company: r.company || '',
    region: r.region || '', notes: r.notes || '', active: r.active == null ? undefined : !!r.active,
    createdAt: r.created_at, updatedAt: r.updated_at
  }, r.extra_json);
}

function rowToProduct(r) {
  return withExtra({
    id: r.id, name: r.name, tradeName: r.trade_name || '', activeIngredient: r.active_ingredient || '',
    concentration: r.concentration || '', company: r.company || '', unit: r.unit || 'عبوة',
    purchasePrice: r.purchase_price || 0, salePrice: r.sale_price || 0,
    minStock: r.min_stock || 0, currentStock: r.current_stock || 0,
    category: r.category || 'insecticide', notes: r.notes || '',
    active: r.active == null ? undefined : !!r.active,
    createdAt: r.created_at, updatedAt: r.updated_at
  }, r.extra_json);
}

function loadAllData() {
  const database = initDatabase();

  const customers = database.prepare('SELECT * FROM customers ORDER BY name').all().map(rowToCustomer);
  const representatives = database.prepare('SELECT * FROM representatives ORDER BY name').all().map(rowToRep);
  const products = database.prepare('SELECT * FROM products ORDER BY name').all().map(rowToProduct);

  const invoices = database.prepare('SELECT * FROM invoices ORDER BY created_at DESC').all().map(r => withExtra({
    id: r.id, number: r.number, customerId: r.customer_id, customerName: r.customer_name,
    items: JSON.parse(r.items_json || '[]'), subtotal: r.subtotal, discount: r.discount,
    total: r.total, notes: r.notes || '', date: r.date, createdAt: r.created_at, updatedAt: r.updated_at
  }, r.extra_json));

  const collections = database.prepare('SELECT * FROM collections ORDER BY date DESC').all().map(r => withExtra({
    id: r.id, invoiceId: r.invoice_id || undefined, customerId: r.customer_id, customerName: r.customer_name, amount: r.amount,
    date: r.date, notes: r.notes || '', createdAt: r.created_at, batchId: r.batch_id || undefined
  }, r.extra_json));

  const returns = database.prepare('SELECT * FROM returns ORDER BY date DESC').all().map(r => withExtra({
    id: r.id, invoiceId: r.invoice_id || '', customerId: r.customer_id, customerName: r.customer_name,
    items: JSON.parse(r.items_json || '[]'), total: r.total, totalCost: r.total_cost || 0,
    refundAmount: r.refund_amount || 0, date: r.date,
    notes: r.notes || '', createdAt: r.created_at,
    cancelledAt: r.cancelled_at || undefined,
    cancelReason: r.cancel_reason || undefined,
    cashRefundOutstanding: Number(r.cash_refund_outstanding) || 0
  }, r.extra_json));

  const stockReceipts = database.prepare('SELECT * FROM stock_receipts ORDER BY date DESC').all().map(r => withExtra({
    id: r.id, representativeId: r.representative_id, representativeName: r.representative_name,
    items: JSON.parse(r.items_json || '[]'), totalValue: r.total_value || 0, paidAmount: r.paid_amount || 0,
    date: r.date, notes: r.notes || '', createdAt: r.created_at,
    overpaidGap: Number(r.overpaid_gap) || 0,
    costUnknownQty: Number(r.cost_unknown_qty) || 0
  }, r.extra_json));

  const representativeReturns = database.prepare('SELECT * FROM representative_returns ORDER BY date DESC').all().map(r => withExtra({
    id: r.id, representativeId: r.representative_id, representativeName: r.representative_name,
    items: JSON.parse(r.items_json || '[]'), totalValue: r.total_value || 0,
    date: r.date, notes: r.notes || '', createdAt: r.created_at,
    costUnknownQty: Number(r.cost_unknown_qty) || 0
  }, r.extra_json));

  const payments = database.prepare('SELECT * FROM payments ORDER BY date DESC').all().map(r => withExtra({
    id: r.id, receiptId: r.receipt_id || undefined,
    representativeId: r.representative_id, representativeName: r.representative_name,
    amount: r.amount, date: r.date, notes: r.notes || '', createdAt: r.created_at,
    kind: r.kind || undefined
  }, r.extra_json));

  const stockMovements = database.prepare('SELECT * FROM stock_movements ORDER BY date DESC, created_at DESC').all().map(r => withExtra({
    id: r.id, productId: r.product_id, productName: r.product_name, type: r.type,
    quantity: r.quantity, reference: r.reference || '', date: r.date, notes: r.notes || '',
    direction: r.direction || undefined,
    createdAt: r.created_at || undefined
  }, r.extra_json));

  const settingsRow = database.prepare('SELECT * FROM settings WHERE id = 1').get();
  const settingsExtra = (() => {
    try {
      const v = JSON.parse(settingsRow?.extra_json || '{}');
      return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch (_) { return {}; }
  })();
  const settings = {
    ...settingsExtra,
    name: settingsRow?.name || 'شركة المبيدات الزراعية',
    phone: settingsRow?.phone || '',
    address: settingsRow?.address || '',
    logo: settingsRow?.logo || undefined,
    currency: settingsRow?.currency || 'ج.م',
    profitPassword: settingsRow?.profit_password || '',
    trialPeriodDays: settingsRow?.trial_period_days != null ? Number(settingsRow.trial_period_days) : undefined
  };

  const licenseRow = database.prepare('SELECT * FROM license WHERE id = 1').get();
  // مهم جداً: لا نثق بعمود activated وحده (قابل للتعديل يدوياً في ملف SQLite
  // من أي شخص لديه محرر SQLite). نعيد التحقق الكامل من توقيع الكود المخزَّن
  // نفسه (license_code) في كل مرة تُقرأ فيها البيانات — هذا هو مصدر الحقيقة.
  // لو قاعدة البيانات اتمسحت (إعادة تثبيت) بنقرأ كود التفعيل من سجل المستندات
  const record = licenseMod.readActivationRecord(deviceDir());
  const storedCode = licenseRow?.license_code || (record && record.code) || '';
  // الهوية المثبَّتة، لا بصمة العتاد الطازجة (البصمة بتتغير مع تحديث/عتاد جديد)
  const identity = licenseMod.resolveDeviceIdentity(deviceDir());
  const currentMachineId = identity.id;
  const integrityOk = (() => { const r = integrityMod.checkIntegrity(); return !r.checked || r.ok; })();
  const verified = (storedCode && integrityOk)
    ? licenseMod.verifyLicenseForDevice(storedCode, deviceDir())
    : { valid: false };
  const license = {
    activated: !!verified.valid,
    type: verified.valid ? verified.type : 'trial',
    machineId: currentMachineId,
    expiresAt: verified.valid ? verified.expiresAt : undefined,
    activatedAt: licenseRow?.activated_at || undefined,
    licenseCode: storedCode || undefined
  };

  // بضاعة أول المدة: مستند مستقل، مش فاتورة شراء — بيتحمّل زي أي جدول تاني
  let openingStockDocs = [];
  try {
    openingStockDocs = database.prepare('SELECT * FROM opening_stock_docs ORDER BY date DESC, created_at DESC').all().map(r => withExtra({
      id: r.id,
      number: r.number,
      date: r.date,
      createdBy: r.created_by || '',
      status: r.status || 'draft',
      entryMode: r.entry_mode || 'manual',
      lines: JSON.parse(r.lines_json || '[]'),
      adjustments: JSON.parse(r.adjustments_json || '[]'),
      notes: r.notes || '',
      createdAt: r.created_at,
      approvedAt: r.approved_at || undefined,
      cancelledAt: r.cancelled_at || undefined,
      approvedValue: r.approved_value || 0,
      approvedUnknownLines: r.approved_unknown_lines || 0
    }, r.extra_json));
  } catch (e) { openingStockDocs = []; }

  let inventoryLayers = [];
  try {
    inventoryLayers = database.prepare('SELECT * FROM inventory_layers').all().map(r => withExtra({
      id: r.id, productId: r.product_id, quantity: r.quantity, unitCost: r.unit_cost,
      receiptId: r.receipt_id, date: r.date,
      costUnknown: r.cost_unknown ? true : undefined,
      originReceiptId: r.origin_receipt_id || undefined,
      sourceLineIndex: r.source_line_index == null ? undefined : Number(r.source_line_index)
    }, r.extra_json));
  } catch (e) { inventoryLayers = []; }

  const auditLogs = database.prepare('SELECT * FROM audit_logs ORDER BY timestamp DESC').all().map(r => withExtra({
    id: r.id, action: r.action, entity: r.entity, entityId: r.entity_id || '',
    details: r.details || '', timestamp: r.timestamp,
    amount: r.amount == null ? undefined : Number(r.amount),
    party: r.party || undefined,
    direction: r.direction || undefined,
    effectDate: r.effect_date || undefined
  }, r.extra_json));

  const savedAt = database.prepare("SELECT value FROM meta WHERE key = 'saved_at'").get()?.value || undefined;

  let trialStart = database.prepare("SELECT value FROM meta WHERE key = 'trial_start'").get()?.value;
  if (!trialStart) {
    trialStart = new Date().toISOString();
    database.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('trial_start', ?)").run(trialStart);
  }

  // D-02: مقارنة البصمة مع اللي اتخزنت وقت آخر حفظ
  let integrity = 'unsigned';
  try {
    const stored = storedDataHash(database);
    if (stored) integrity = computeDataHash(database) === stored ? 'ok' : 'tampered';
  } catch (_) { integrity = 'unsigned'; }

  // EXP-01: حقول علوية مستقبلية + حالة جهاز آخر حفظة من الواجهة (العملية
  // الرئيسية ما تقدرش تقرا localStorage الواجهة، فالواجهة بتبعت deviceState
  // مع كل حفظة سطح مكتب وبتتخزن في meta — اليومية بتاخد آخر حالة محفوظة).
  const extraTop = parseMetaJson(metaGet(database, 'extra_top_json')) || {};
  for (const k of UNSAFE_EXTRA_KEYS) delete extraTop[k];
  const deviceState = parseMetaJson(metaGet(database, 'device_state_json'));
  const storedSchema = Number(metaGet(database, 'schema_version'));
  const storedRevision = Number(metaGet(database, 'revision'));
  return {
    ...extraTop,
    customers, representatives, products, invoices, collections, returns,
    stockReceipts, representativeReturns, payments, stockMovements,
    openingStockDocs,
    inventoryLayers,
    settings, license, auditLogs, trialStart, savedAt, integrity,
    // U-042: مخطط أحدث من البرنامج لا يُخفَّض في قاعدة سطح المكتب كمان
    schemaVersion: Number.isFinite(storedSchema) && storedSchema > 2 ? storedSchema : 2,
    ...(Number.isFinite(storedRevision) && storedRevision > 0 ? { revision: storedRevision } : {}),
    ...(deviceState ? { deviceState } : {}),
    // D-14: مدة التجربة جزء من البيانات، مش إعداد مستور
    trialPeriodDays: (settings && settings.trialPeriodDays != null) ? settings.trialPeriodDays : undefined
  };
}

function countIncoming(data) {
  return (data.customers?.length || 0) + (data.products?.length || 0) + (data.invoices?.length || 0)
    + (data.representatives?.length || 0) + (data.stockReceipts?.length || 0)
    + (data.collections?.length || 0) + (data.returns?.length || 0) + (data.payments?.length || 0)
    + (data.openingStockDocs?.length || 0);
}

function countStored(database) {
  const row = database.prepare(`SELECT
    (SELECT COUNT(*) FROM customers) + (SELECT COUNT(*) FROM products) +
    (SELECT COUNT(*) FROM invoices) + (SELECT COUNT(*) FROM representatives) +
    (SELECT COUNT(*) FROM stock_receipts) + (SELECT COUNT(*) FROM collections) +
    (SELECT COUNT(*) FROM returns) + (SELECT COUNT(*) FROM payments) +
    (SELECT COUNT(*) FROM opening_stock_docs) AS n`).get();
  return row ? row.n : 0;
}

/**
 * D-02 (المراجع): بصمة سلامة على مسار SQLite — نفس فكرة integrityHash في مسار
 * localStorage. البصمة بتتحسب على تفريغ قانوني للجداول (مرتّب بـrowid)، فلو صف
 * اتعدّل من برّه البرنامج البصمة بتختلف ويتقال «معدَّلة».
 */
const HASH_TABLES = [
  'customers', 'representatives', 'products', 'invoices', 'collections', 'returns',
  'stock_receipts', 'representative_returns', 'payments', 'stock_movements',
  'audit_logs', 'opening_stock_docs', 'inventory_layers'
];

function computeDataHash(database) {
  const crypto = require('crypto');
  const h = crypto.createHash('sha256');
  for (const table of HASH_TABLES) {
    let rows = [];
    try { rows = database.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all(); } catch (_) { rows = []; }
    // EXP-01: extra_json الفاضي ما يدخلش البصمة — إضافة العمود عند الترقية
    // ما تخليش قاعدة عميل سليمة تبان «معدَّلة من بره». غير الفاضي داخل:
    // مسحه/تعديله من بره بيكسر البصمة المخزنة.
    const canonicalRows = rows.map(r => {
      if (!r || !('extra_json' in r) || r.extra_json) return r;
      const { extra_json, ...rest } = r;
      return rest;
    });
    h.update(table + ':');
    h.update(JSON.stringify(canonicalRows));
    h.update('|');
  }
  // حالة الجهاز/الحقول العلوية المستقبلية في meta داخل البصمة لو موجودة —
  // غيابها في قاعدة قديمة ما يغيّرش بصمتها، وحذفها بعد وجودها بيكسرها.
  for (const key of ['device_state_json', 'extra_top_json', 'schema_version', 'revision']) {
    const v = metaGet(database, key);
    if (v != null) { h.update('meta:' + key + '='); h.update(String(v)); h.update('|'); }
  }
  return h.digest('hex');
}

function storedDataHash(database) {
  try {
    return database.prepare("SELECT value FROM meta WHERE key = 'data_hash'").get()?.value || null;
  } catch (_) { return null; }
}

function saveAllData(data, options) {
  const database = initDatabase();
  // لا تُكتب حالة فارغة فوق قاعدة فيها بيانات — الحالة الفارغة غالباً نافذة
  // أُغلقت في منتصف الحفظ أو خطأ في الواجهة، وليست طلب مسح (المسح له مسار
  // صريح من الإعدادات)
  if (!options?.allowEmpty && countIncoming(data) === 0 && countStored(database) > 0) {
    console.error('رفض حفظ حالة فارغة فوق قاعدة بيانات غير فارغة');
    return { success: false, error: 'رفض الحفظ: الحالة القادمة فارغة والبيانات الحالية موجودة' };
  }
  // E-08 (r46b): الفحص عند الحفظ مش عند التحميل بس — قاعدة معدَّلة ما تتقفلش كحقيقة.
  if (!(options && options.allowTamperedWrite)) {
    let tampered = false;
    try {
      const stored = storedDataHash(database);
      if (stored && stored !== computeDataHash(database)) tampered = true;
    } catch (e) {
      console.error('تعذّر فحص بصمة القاعدة قبل الحفظ:', e && e.message);
    }
    if (tampered) {
      console.error(TAMPERED_REFUSED_MESSAGE);
      return { success: false, error: TAMPERED_REFUSED_MESSAGE };
    }
  }
  // R38b (المراجع): الحماية كانت على الهاتف بس. مسار إلكترون كان بيحفظ نسخة
  // قديمة فوق الأحدث بصمت. نفس قاعدة src/lib/saveBaseline.ts (القرار مشترك
  // بالنص: القرص أحدث من أساس الجلسة ⇒ رفض).
  // D-18: القرار هنا، والقرار بالرفض **بره** الـtry. أي تعبير جوه الـtry بيقدر
  // يرمي، ولو الـreturn نفسه جوّه الـtry فالرمية بتلغي الرفض وبتكمّل حفظ.
  let refuseSave = false;
  try {
    const diskSavedAt = Date.parse(String(database.prepare("SELECT value FROM meta WHERE key = 'saved_at'").get()?.value || '')) || 0;
    const baselineSavedAt = Number(options && options.baselineSavedAt) || 0;
    const mineSavedAt = Date.parse(String((data && data.savedAt) || '')) || 0;
    // P-003 (r53): الاستعادة/الاستيراد المتعمَّد بيكتب فوق الأحدث بقرار من
    // المستخدم. العلم كان بيتقرا في الواجهة بس (localStorage) والقاعدة كانت
    // بترفضه ⇒ استعادة نسخة أقدم على الكمبيوتر تفشل برسالة «مااتحفظش على الجهاز»
    // بعد ما القاعدة اتكتبت فعلاً. البوابة بتحترم العلم هنا كمان.
    refuseSave = !(options && options.allowStaleWrite)
      && diskSavedAt > 0 && baselineSavedAt > 0 && diskSavedAt > baselineSavedAt && diskSavedAt !== mineSavedAt;
  } catch (e) {
    // قراءة فاشلة: نكمل الحفظ العادي — بس مش بصمت: أي خطأ هنا لازم يبان في السجل.
    console.error('تعذّر قراءة أساس الحفظ من القرص:', e && e.message);
  }
  if (refuseSave) {
    console.error(SAVE_REFUSED_MESSAGE);
    return { success: false, error: SAVE_REFUSED_MESSAGE };
  }

  const tx = database.transaction(() => {
    // Clear and re-insert (simple full replace for reliability)
    database.exec(`
      DELETE FROM customers; DELETE FROM representatives; DELETE FROM products;
      DELETE FROM invoices; DELETE FROM collections; DELETE FROM returns;
      DELETE FROM stock_receipts; DELETE FROM representative_returns; DELETE FROM payments;
      DELETE FROM stock_movements; DELETE FROM audit_logs;
      DELETE FROM opening_stock_docs;
      DELETE FROM inventory_layers;
    `);

    const insCustomer = database.prepare(`INSERT INTO customers (id,name,phone,address,region,notes,status,representative_id,opening_balance,active,created_at,updated_at,extra_json)
      VALUES (@id,@name,@phone,@address,@region,@notes,@status,@representativeId,@openingBalance,@active,@createdAt,@updatedAt,@extraJson)`);
    for (const c of data.customers || []) {
      insCustomer.run({
        id: c.id, name: c.name, phone: c.phone || '', address: c.address || '',
        region: c.region || '', notes: c.notes || '', status: c.status || 'active',
        representativeId: c.representativeId || null, openingBalance: c.openingBalance || 0,
        active: c.active === false ? 0 : 1,
        createdAt: c.createdAt, updatedAt: c.updatedAt, extraJson: extraJsonOf('customers', c)
      });
    }

    const insRep = database.prepare(`INSERT INTO representatives (id,name,phone,company,region,notes,active,created_at,updated_at,extra_json)
      VALUES (@id,@name,@phone,@company,@region,@notes,@active,@createdAt,@updatedAt,@extraJson)`);
    for (const r of data.representatives || []) {
      insRep.run({
        id: r.id, name: r.name, phone: r.phone || '', company: r.company || '',
        region: r.region || '', notes: r.notes || '', active: r.active === false ? 0 : 1,
        createdAt: r.createdAt, updatedAt: r.updatedAt, extraJson: extraJsonOf('representatives', r)
      });
    }

    const insProduct = database.prepare(`INSERT INTO products (id,name,trade_name,active_ingredient,concentration,company,unit,purchase_price,sale_price,min_stock,current_stock,category,notes,active,created_at,updated_at,extra_json)
      VALUES (@id,@name,@tradeName,@activeIngredient,@concentration,@company,@unit,@purchasePrice,@salePrice,@minStock,@currentStock,@category,@notes,@active,@createdAt,@updatedAt,@extraJson)`);
    for (const p of data.products || []) {
      insProduct.run({
        id: p.id, name: p.name, tradeName: p.tradeName || '', activeIngredient: p.activeIngredient || '',
        concentration: p.concentration || '', company: p.company || '', unit: p.unit || 'عبوة',
        purchasePrice: p.purchasePrice || 0, salePrice: p.salePrice || 0, minStock: p.minStock || 0,
        currentStock: p.currentStock || 0, category: p.category || 'insecticide', notes: p.notes || '',
        active: p.active === false ? 0 : 1,
        createdAt: p.createdAt, updatedAt: p.updatedAt, extraJson: extraJsonOf('products', p)
      });
    }

    const insInvoice = database.prepare(`INSERT INTO invoices (id,number,customer_id,customer_name,items_json,subtotal,discount,total,notes,date,created_at,updated_at,extra_json)
      VALUES (@id,@number,@customerId,@customerName,@itemsJson,@subtotal,@discount,@total,@notes,@date,@createdAt,@updatedAt,@extraJson)`);
    for (const inv of data.invoices || []) {
      insInvoice.run({
        id: inv.id, number: inv.number, customerId: inv.customerId, customerName: inv.customerName,
        itemsJson: JSON.stringify(inv.items || []), subtotal: inv.subtotal || 0, discount: inv.discount || 0,
        total: inv.total || 0, notes: inv.notes || '', date: inv.date, createdAt: inv.createdAt, updatedAt: inv.updatedAt, extraJson: extraJsonOf('invoices', inv)
      });
    }

    const insCol = database.prepare(`INSERT INTO collections (id,invoice_id,customer_id,customer_name,amount,date,notes,batch_id,created_at,extra_json)
      VALUES (@id,@invoiceId,@customerId,@customerName,@amount,@date,@notes,@batchId,@createdAt,@extraJson)`);
    for (const c of data.collections || []) {
      insCol.run({ id: c.id, invoiceId: c.invoiceId || '', customerId: c.customerId, customerName: c.customerName, amount: c.amount, date: c.date, notes: c.notes || '', batchId: c.batchId || '', createdAt: c.createdAt, extraJson: extraJsonOf('collections', c) });
    }

    const insRet = database.prepare(`INSERT INTO returns (id,invoice_id,customer_id,customer_name,items_json,total,total_cost,refund_amount,date,notes,created_at,cancelled_at,cancel_reason,cash_refund_outstanding,extra_json)
      VALUES (@id,@invoiceId,@customerId,@customerName,@itemsJson,@total,@totalCost,@refundAmount,@date,@notes,@createdAt,@cancelledAt,@cancelReason,@cashRefund,@extraJson)`);
    for (const r of data.returns || []) {
      insRet.run({
        id: r.id, invoiceId: r.invoiceId || '', customerId: r.customerId, customerName: r.customerName,
        itemsJson: JSON.stringify(r.items || []), total: r.total || 0, totalCost: r.totalCost || 0,
        refundAmount: Number.isFinite(Number(r.refundAmount)) ? Number(r.refundAmount) : 0,
        date: r.date, notes: r.notes || '', createdAt: r.createdAt,
        cancelledAt: r.cancelledAt || '', cancelReason: r.cancelReason || '',
        cashRefund: Number(r.cashRefundOutstanding) || 0, extraJson: extraJsonOf('returns', r)
      });
    }

    const insRec = database.prepare(`INSERT INTO stock_receipts (id,representative_id,representative_name,items_json,total_value,paid_amount,date,notes,created_at,overpaid_gap,cost_unknown_qty,extra_json)
      VALUES (@id,@representativeId,@representativeName,@itemsJson,@totalValue,@paidAmount,@date,@notes,@createdAt,@overpaidGap,@costUnknownQty,@extraJson)`);
    for (const s of data.stockReceipts || []) {
      insRec.run({
        id: s.id, representativeId: s.representativeId, representativeName: s.representativeName,
        itemsJson: JSON.stringify(s.items || []), totalValue: s.totalValue || 0, paidAmount: s.paidAmount || 0,
        date: s.date, notes: s.notes || '', createdAt: s.createdAt,
        overpaidGap: Number(s.overpaidGap) || 0, costUnknownQty: Number(s.costUnknownQty) || 0, extraJson: extraJsonOf('stockReceipts', s)
      });
    }

    const insRepRet = database.prepare(`INSERT INTO representative_returns (id,representative_id,representative_name,items_json,total_value,date,notes,cost_unknown_qty,created_at,extra_json)
      VALUES (@id,@representativeId,@representativeName,@itemsJson,@totalValue,@date,@notes,@costUnknownQty,@createdAt,@extraJson)`);
    for (const r of data.representativeReturns || []) {
      insRepRet.run({
        id: r.id, representativeId: r.representativeId, representativeName: r.representativeName,
        itemsJson: JSON.stringify(r.items || []), totalValue: r.totalValue || 0,
        date: r.date, notes: r.notes || '', costUnknownQty: Number(r.costUnknownQty) || 0,
        createdAt: r.createdAt, extraJson: extraJsonOf('representativeReturns', r)
      });
    }

    const insPay = database.prepare(`INSERT INTO payments (id,receipt_id,representative_id,representative_name,amount,date,notes,kind,created_at,extra_json)
      VALUES (@id,@receiptId,@representativeId,@representativeName,@amount,@date,@notes,@kind,@createdAt,@extraJson)`);
    for (const p of data.payments || []) {
      insPay.run({ id: p.id, receiptId: p.receiptId || '', representativeId: p.representativeId, representativeName: p.representativeName, amount: p.amount, date: p.date, notes: p.notes || '', kind: p.kind || '', createdAt: p.createdAt, extraJson: extraJsonOf('payments', p) });
    }

    const insMov = database.prepare(`INSERT INTO stock_movements (id,product_id,product_name,type,quantity,reference,date,notes,direction,created_at,extra_json)
      VALUES (@id,@productId,@productName,@type,@quantity,@reference,@date,@notes,@direction,@createdAt,@extraJson)`);
    for (const m of (data.stockMovements || [])) {
      insMov.run({
        id: m.id, productId: m.productId, productName: m.productName, type: m.type,
        quantity: m.quantity, reference: m.reference || '', date: m.date, notes: m.notes || '',
        direction: m.direction || '', createdAt: m.createdAt || '', extraJson: extraJsonOf('stockMovements', m)
      });
    }

    const s = data.settings || {};
    // EXP-01: باقي الإعدادات (دعوة/قفل/نسخ تلقائي/بصمة…) في extra_json —
    // الأعمدة المعروفة برّه عشان ما تتكررش بحقيقتين.
    const settingsExtra = { ...s };
    for (const k of ['name', 'phone', 'address', 'logo', 'currency', 'profitPassword', 'trialPeriodDays']) delete settingsExtra[k];
    database.prepare(`UPDATE settings SET name=@name, phone=@phone, address=@address, logo=@logo, currency=@currency, profit_password=@profitPassword, trial_period_days=@trialPeriodDays, extra_json=@extraJson WHERE id=1`)
      .run({ name: s.name || '', phone: s.phone || '', address: s.address || '', logo: s.logo || '', currency: s.currency || 'ج.م', profitPassword: s.profitPassword || '', trialPeriodDays: (data.trialPeriodDays != null ? Number(data.trialPeriodDays) : null), extraJson: JSON.stringify(settingsExtra) });

    const lic = data.license || {};
    // إعادة تحقق مستقلة من كود الترخيص هنا في العملية الرئيسية قبل الحفظ —
    // لا نثق بعلم activated القادم من واجهة المستخدم مباشرة (دفاع إضافي: حتى
    // لو حاول أحد استدعاء الحفظ يدوياً بعلم activated=true بدون كود صالح فعلياً).
    const currentMachineId = licenseMod.getOrCreateDeviceId(deviceDir());
    // الكود المحفوظ مش بيتمسح بكود فاضي جاي من الواجهة: تحديث أو جلسة تجربة
    // مايخلّيش الترخيص يضيع (شكوى «طلب كود جديد بعد التحديث»).
    const storedRow = database.prepare('SELECT license_code FROM license WHERE id = 1').get();
    const effectiveCode = (lic.licenseCode && String(lic.licenseCode).trim()) || (storedRow && storedRow.license_code) || '';
    const integrityOkSave = (() => { const r = integrityMod.checkIntegrity(); return !r.checked || r.ok; })();
    const verified = (effectiveCode && integrityOkSave)
      ? licenseMod.isStoredLicenseValid(effectiveCode, currentMachineId)
      : { valid: false };
    database.prepare(`UPDATE license SET activated=@activated, type=@type, machine_id=@machineId, expires_at=@expiresAt, activated_at=@activatedAt, license_code=@licenseCode WHERE id=1`)
      .run({
        activated: verified.valid ? 1 : 0,
        type: verified.valid ? verified.type : 'trial',
        machineId: currentMachineId,
        expiresAt: (verified.valid && verified.expiresAt) || null,
        activatedAt: verified.valid ? (lic.activatedAt || new Date().toISOString()) : null,
        licenseCode: effectiveCode
      });

    // نسخة من التفعيل خارج قاعدة البيانات، عشان إعادة التثبيت ماتطلبش كوداً جديداً
    if (verified.valid) {
      licenseMod.writeActivationRecord(deviceDir(), {
        code: effectiveCode,
        type: verified.type,
        expiresAt: verified.expiresAt || null,
        activatedAt: lic.activatedAt || new Date().toISOString(),
        machineId: currentMachineId
      });
    }

    if (data.trialStart) {
      database.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('trial_start', ?)").run(data.trialStart);
    }
    if (data.savedAt) {
      database.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('saved_at', ?)").run(data.savedAt);
    }
    const insOpening = database.prepare(`INSERT INTO opening_stock_docs (id,number,date,created_by,status,entry_mode,lines_json,adjustments_json,notes,approved_at,cancelled_at,approved_value,approved_unknown_lines,created_at,extra_json)
      VALUES (@id,@number,@date,@createdBy,@status,@entryMode,@linesJson,@adjustmentsJson,@notes,@approvedAt,@cancelledAt,@approvedValue,@approvedUnknownLines,@createdAt,@extraJson)`);
    for (const d of data.openingStockDocs || []) {
      insOpening.run({
        id: d.id, number: d.number, date: d.date, createdBy: d.createdBy || '',
        status: d.status || 'draft', entryMode: d.entryMode || 'manual',
        linesJson: JSON.stringify(d.lines || []),
        adjustmentsJson: JSON.stringify(d.adjustments || []),
        notes: d.notes || '', approvedAt: d.approvedAt || '', cancelledAt: d.cancelledAt || '',
        approvedValue: d.approvedValue || 0, approvedUnknownLines: d.approvedUnknownLines || 0,
        createdAt: d.createdAt, extraJson: extraJsonOf('openingStockDocs', d)
      });
    }

    const insLayer = database.prepare(`INSERT INTO inventory_layers (id,product_id,quantity,unit_cost,receipt_id,date,cost_unknown,origin_receipt_id,source_line_index,extra_json)
      VALUES (@id,@productId,@quantity,@unitCost,@receiptId,@date,@costUnknown,@originReceiptId,@sourceLineIndex,@extraJson)`);
    for (const l of data.inventoryLayers || []) {
      insLayer.run({
        id: l.id, productId: l.productId, quantity: l.quantity, unitCost: l.unitCost,
        receiptId: l.receiptId, date: l.date,
        costUnknown: l.costUnknown ? 1 : 0,
        originReceiptId: l.originReceiptId || '',
        sourceLineIndex: l.sourceLineIndex == null ? null : Number(l.sourceLineIndex), extraJson: extraJsonOf('inventoryLayers', l)
      });
    }

    const insAudit = database.prepare(`INSERT INTO audit_logs (id,action,entity,entity_id,details,timestamp,amount,party,direction,effect_date,extra_json)
      VALUES (@id,@action,@entity,@entityId,@details,@timestamp,@amount,@party,@direction,@effectDate,@extraJson)`);
    for (const a of (data.auditLogs || [])) {
      insAudit.run({ id: a.id, action: a.action, entity: a.entity, entityId: a.entityId || '', details: a.details || '', timestamp: a.timestamp, amount: a.amount == null ? null : Number(a.amount), party: a.party || '', direction: a.direction || '', effectDate: a.effectDate || '', extraJson: extraJsonOf('auditLogs', a) });
    }
    // EXP-01: حالة الجهاز (من الواجهة مع الحفظة) + حقول علوية مستقبلية +
    // مخطط/إصدار — في meta، وداخلة بصمة القاعدة تحت. deviceState الغايبة
    // ما تمسحش المحفوظة (استيراد/حفظة داخلية بلا حالة جهاز)، والفارغة {}
    // كمان ما تمسحش عدّادات محفوظة.
    if (data.deviceState && typeof data.deviceState === 'object' && !Array.isArray(data.deviceState)
        && Object.keys(data.deviceState).length > 0) {
      metaSet(database, 'device_state_json', JSON.stringify(data.deviceState));
    }
    metaSet(database, 'extra_top_json', JSON.stringify(extraTopOf(data)));
    if (Number.isFinite(Number(data.schemaVersion)) && Number(data.schemaVersion) > 0) {
      metaSet(database, 'schema_version', String(Number(data.schemaVersion)));
    }
    if (Number.isFinite(Number(data.revision)) && Number(data.revision) > 0) {
      metaSet(database, 'revision', String(Number(data.revision)));
    }
    // D-02/U-042: البصمة على المحتوى **النهائي** بعد كل الجداول — كانت
    // بتتحسب قبل إدخال أول المدة/الطبقات/التدقيق فأي صف فيهم يخلي الحفظ
    // اللي بعده يبان «معدَّل من بره» ويرفض.
    try {
      database.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('data_hash', ?)").run(computeDataHash(database));
    } catch (_) { /* البصمة مش حرجة للحفظ نفسه */ }
  });

  tx();
  return { success: true };
}

function exportJson() {
  // EXP-01 (عيب ٨): يومية/تصدير العملية الرئيسية شامل زي اليدوي بالحرف —
  // كل البيانات + deviceState (آخر حالة جهاز بعتتها الواجهة مع حفظة) +
  // بصمة شاملة على المحتوى كله بنفس صيغة الواجهة. قبل كده اليومية كانت
  // تفريغ قاعدة خام بلا deviceState وبلا بصمة، فاسترجاعها أضعف من اليدوي.
  // لو مفيش deviceState محفوظة لسه (قاعدة ما اتحفظتش من واجهة النسخة دي)
  // بنكتب كائنًا فارغًا صريحًا بدل غياب صامت — الاستيراد بيفرّق بين
  // «ملف قديم بلا حالة جهاز» و«حالة جهاز فارغة» في مزامنة كود الدعوة.
  const data = loadAllData();
  if (!data.deviceState || typeof data.deviceState !== 'object') data.deviceState = {};
  delete data.integrityHash;
  data.integrityHash = computeExportIntegrityHash(data);
  return JSON.stringify(data, null, 2);
}

/**
 * القفل التاني (E93): قاعدة البيانات نفسها ما تقبلش تحفظ مبلغ كنص أو مستند
 * بلا بنود، حتى لو حد نادى importJson من غير المعاينة. القفل الأول في الواجهة
 * (src/db/importValidation.ts) بيدي رسالة بالعربي؛ ده هنا شبكة أمان أخيرة.
 */
function importProblems(data) {
  const problems = [];
  const isNum = v => typeof v === 'number' && Number.isFinite(v);
  const numLike = v => isNum(v) || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)));
  const needNum = (row, path, field, label) => {
    if (row && row[field] != null && !numLike(row[field])) problems.push(`${label}: ${field} «${String(row[field])}» مش رقم`);
  };
  const needItems = (row, label) => {
    if (!row || !Array.isArray(row.items) || row.items.length === 0) problems.push(`${label} بلا بنود`);
  };
  const money = {
    invoices: ['subtotal', 'discount', 'total', 'paid'],
    returns: ['total', 'totalCost', 'refundAmount'],
    collections: ['amount'],
    payments: ['amount'],
    stockReceipts: ['totalValue', 'paidAmount'],
    representativeReturns: ['totalValue'],
    customers: ['openingBalance'],
    products: ['purchasePrice', 'salePrice', 'currentStock', 'minStock']
  };
  for (const [section, fields] of Object.entries(money)) {
    (data[section] || []).forEach((row, i) => {
      const label = `${section}[${i}]` + (row && (row.number || row.id) ? ` (${row.number || row.id})` : '');
      for (const f of fields) needNum(row, section, f, label);
    });
  }
  // E96: سطر فاضي أو إعدادات مش كائن — ترفض في القاعدة كمان
  for (const section of ['customers', 'products', 'invoices', 'returns', 'collections',
    'payments', 'stockReceipts', 'representativeReturns', 'stockMovements', 'inventoryLayers', 'auditLogs']) {
    (data[section] || []).forEach((row, i) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) problems.push(`${section}[${i}]: سطر فاضي`);
    });
  }
  (data.customers || []).forEach((c, i) => {
    if (c && typeof c === 'object' && !String(c.name == null ? '' : c.name).trim()) problems.push(`customers[${i}]: عميل بلا اسم`);
  });
  if (data.settings === null || (data.settings !== undefined && (typeof data.settings !== 'object' || Array.isArray(data.settings)))) {
    problems.push('settings: الإعدادات مش كائن بيانات');
  }
  for (const section of ['invoices', 'returns', 'stockReceipts', 'representativeReturns']) {
    (data[section] || []).forEach((row, i) => {
      const label = `${section}[${i}]` + (row && (row.number || row.id) ? ` (${row.number || row.id})` : '');
      needItems(row, label);
      (row && row.items ? row.items : []).forEach((it, j) => {
        const il = `${label} بند ${j + 1}`;
        if (it && it.quantity != null && !numLike(it.quantity)) problems.push(`${il}: الكمية مش رقم`);
        const priceField = section === 'stockReceipts' || section === 'representativeReturns' ? 'unitCost' : 'unitPrice';
        if (it && it[priceField] != null && !numLike(it[priceField])) problems.push(`${il}: ${priceField} مش رقم`);
      });
    });
  }
  // بضاعة أول المدة: مستند بلا سطور أو سطر بكمية مش رقم أو تكلفة مش رقم
  (data.openingStockDocs || []).forEach((doc, i) => {
    const label = `openingStockDocs[${i}]` + (doc && doc.number ? ` (${doc.number})` : '');
    if (!doc || !Array.isArray(doc.lines) || doc.lines.length === 0) {
      problems.push(`${label} بلا سطور`);
      return;
    }
    doc.lines.forEach((line, j) => {
      const ll = `${label} سطر ${j + 1}`;
      if (line && line.quantity != null && !numLike(line.quantity)) problems.push(`${ll}: الكمية مش رقم`);
      if (line && line.unitCost != null && !numLike(line.unitCost)) problems.push(`${ll}: التكلفة مش رقم`);
      if (line && line.quantity != null && Number(line.quantity) <= 0) problems.push(`${ll}: الكمية لازم تكون أكبر من صفر`);
    });
  });
  return problems;
}

/** تحويل الأرقام المكتوبة كنص إلى أرقام قبل الحفظ — "150" تتخزن 150، و"abc" تترفض */
function coerceAmounts(data) {
  const fields = {
    invoices: ['subtotal', 'discount', 'total', 'paid'],
    returns: ['total', 'totalCost', 'refundAmount'],
    collections: ['amount'],
    payments: ['amount'],
    stockReceipts: ['totalValue', 'paidAmount'],
    representativeReturns: ['totalValue'],
    customers: ['openingBalance'],
    products: ['purchasePrice', 'salePrice', 'currentStock', 'minStock'],
    inventoryLayers: ['quantity', 'unitCost']
  };
  const itemFields = {
    invoices: ['quantity', 'unitPrice', 'total', 'costAtSale'],
    returns: ['quantity', 'unitPrice', 'total', 'costAtSale'],
    stockReceipts: ['quantity', 'unitCost'],
    representativeReturns: ['quantity', 'unitCost']
  };
  const toNum = v => (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : v);
  for (const [section, fs] of Object.entries(fields)) {
    for (const row of (data[section] || [])) {
      if (!row || typeof row !== 'object') continue;
      for (const f of fs) row[f] = toNum(row[f]);
      const ifs = itemFields[section];
      if (ifs && Array.isArray(row.items)) {
        for (const it of row.items) {
          if (!it || typeof it !== 'object') continue;
          for (const f of ifs) it[f] = toNum(it[f]);
        }
      }
    }
  }
  // بضاعة أول المدة: الأرقام بتتحوّل قبل الحفظ، والكمية الغلط بتترفض فوق
  for (const doc of (data.openingStockDocs || [])) {
    if (!doc || typeof doc !== 'object') continue;
    for (const line of (doc.lines || [])) {
      if (!line || typeof line !== 'object') continue;
      for (const f of ['quantity', 'unitCost']) line[f] = toNum(line[f]);
    }
    for (const adj of (doc.adjustments || [])) {
      if (!adj || typeof adj !== 'object') continue;
      for (const line of (adj.lines || [])) {
        if (!line || typeof line !== 'object') continue;
        for (const f of ['quantity', 'unitCost']) line[f] = toNum(line[f]);
      }
    }
  }
  return data;
}

function importJson(jsonStr) {
  const data = JSON.parse(jsonStr);
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { success: false, message: 'ملف غير صالح' };
  }
  if (!Array.isArray(data.customers)) {
    return { success: false, message: 'ملف غير صالح' };
  }
  for (const f of ['products', 'invoices', 'representatives', 'collections', 'returns',
    'stockReceipts', 'payments', 'stockMovements', 'inventoryLayers', 'representativeReturns', 'auditLogs',
    'openingStockDocs']) {
    if (data[f] != null && !Array.isArray(data[f])) {
      return { success: false, message: 'ملف غير صالح: ' + f };
    }
  }
  const total = (data.customers?.length || 0) + (data.products?.length || 0) + (data.invoices?.length || 0);
  if (total === 0) {
    return { success: false, message: 'الملف لا يحتوي أي بيانات. لم يتغيّر شيء.' };
  }
  // القفل التاني: مفيش كتابة قبل ما الأرقام والبنود تتحقق
  coerceAmounts(data);
  const problems = importProblems(data);
  if (problems.length) {
    return {
      success: false,
      message: 'الملف مش صالح: ' + problems[0] + (problems.length > 1 ? ` (وكمان ${problems.length - 1} مشكلة)` : ''),
      problems
    };
  }
  // حقول الترخيص والتجربة لا تأتي من ملف أبداً — نُبقي ترخيص هذا الجهاز
  const current = loadAllData();
  data.license = current.license;
  data.trialStart = data.trialStart || current.trialStart;
  // E-08 / r48: الاستيراد من جوّه البرنامج هو **طريق الرجوع** الوحيد بعد ما
  // البوابة تقفل الحفظ على قاعدة معدَّلة. من غير العلم ده، الاستيراد نفسه كان
  // بيترفض بنفس رسالة «الحفظ متوقف» ⇒ المحل يتقفل نهائي ومفيش علاج، وأسوأ من
  // العيب الأصلي. الملف هنا عدّى التحقق فوق (importProblems)، والبصمة بتتحسب
  // من جديد على المحتوى المستورد بعد الكتابة، فالقفل بيتفك بالاستيراد.
  // P-003 (r53): الاستيراد المتعمَّد بياخد العلمين — وإلا القاعدة ترفض نسخة أقدم
  const saved = saveAllData(data, { allowTamperedWrite: true, allowStaleWrite: true });
  if (saved && saved.success === false) {
    return { success: false, message: saved.error };
  }
  return {
    success: true,
    message: 'تم الاستيراد بنجاح',
    summary: {
      customers: data.customers?.length || 0,
      products: data.products?.length || 0,
      invoices: data.invoices?.length || 0,
      representatives: data.representatives?.length || 0
    }
  };
}

function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}

module.exports = {
  clearLicense,
  initDatabase,
  loadAllData,
  saveAllData,
  exportJson,
  computeExportIntegrityHash,
  importJson,
  getMigrationFailure,
  runMigrationsWith: (database, migrations) => runMigrations(database, migrations),
  allMigrations: () => ALL_MIGRATIONS,
  closeDb,
  getDbPath
};
