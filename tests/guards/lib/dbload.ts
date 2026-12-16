/** يحمّل electron/db.cjs الحقيقي مع بدائل للاختبار (sqlite وelectron) */
import Module from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

export function loadDb(opts: { userData?: string; documents?: string } = {}) {
  const require = createRequire(import.meta.url);
  const tmp = opts.userData || fs.mkdtempSync(path.join(os.tmpdir(), 'agri-guard-'));
  const orig = (Module as any)._load;
  (Module as any)._load = function (request: string, parent: any, isMain: boolean) {
    if (request === 'better-sqlite3') return require('./sqlite-shim.cjs');
    if (request === 'electron') {
      return { app: { getPath: (k: string) => (k === 'documents' && opts.documents ? opts.documents : tmp) } };
    }
    return orig.apply(this, arguments as any);
  };
  try {
    const db = require('../../../electron/db.cjs');
    return { db, tmp };
  } finally {
    (Module as any)._load = orig;
  }
}

export function emptyData(over: any = {}) {
  return {
    customers: [], representatives: [], products: [], invoices: [], collections: [],
    returns: [], stockReceipts: [], inventoryLayers: [], representativeReturns: [],
    payments: [], stockMovements: [], auditLogs: [],
    settings: { name: 'شركة المبادر', phone: '', address: '', currency: 'ج.م', profitPassword: '1234' },
    license: { activated: false, type: 'trial', machineId: '' },
    trialStart: '2026-01-01T00:00:00.000Z',
    ...over
  };
}
