// مولَّد آلياً من src/db/importValidation.ts — متعدّلوش بإيدك (tools/build-import-rules.mjs)
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/db/importValidation.ts
var importValidation_exports = {};
__export(importValidation_exports, {
  IMPORT_SECTION_LABELS_AR: () => IMPORT_SECTION_LABELS_AR,
  MAX_IMPORT_FILE_BYTES: () => MAX_IMPORT_FILE_BYTES,
  collectProductRefs: () => collectProductRefs,
  describeImportProblems: () => describeImportProblems,
  describeRepairedProducts: () => describeRepairedProducts,
  importAliasProblems: () => importAliasProblems,
  importFileTooLarge: () => importFileTooLarge,
  importTooLargeMessage: () => importTooLargeMessage,
  importValueLabel: () => importValueLabel,
  isNumericLike: () => isNumericLike,
  normalizeImportAliases: () => normalizeImportAliases,
  normalizeImportAmounts: () => normalizeImportAmounts,
  parseImportNumber: () => parseImportNumber,
  repairOrphanProducts: () => repairOrphanProducts,
  sectionLabelAr: () => sectionLabelAr,
  validateImportData: () => validateImportData
});
module.exports = __toCommonJS(importValidation_exports);

// src/lib/utils.ts
function normalizeDateStr(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const ymd = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  const dmy = ymd ? null : raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (!ymd && !dmy) return null;
  const y = Number(ymd ? ymd[1] : dmy[3]);
  const mo = Number(ymd ? ymd[2] : dmy[2]);
  const d = Number(ymd ? ymd[3] : dmy[1]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// src/lib/movements.ts
function movementSignedQuantity(m) {
  const qty = Number(m.quantity) || 0;
  if (m.type === "in" || m.type === "return_in" || m.type === "opening") return qty;
  if (m.type === "out" || m.type === "return_out") return -qty;
  if (m.direction) return m.direction === "in" ? qty : -qty;
  const m2 = String(m.notes || "").match(/(-?\d+(?:\.\d+)?)\s*←\s*(-?\d+(?:\.\d+)?)/);
  if (m2) {
    const before = Number(m2[1]);
    const after = Number(m2[2]);
    if (Number.isFinite(before) && Number.isFinite(after) && Math.abs(after - before) > 1e-5) {
      return after > before ? Math.abs(after - before) : -Math.abs(after - before);
    }
  }
  return null;
}

// src/lib/orphanProducts.ts
var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var canonicalProductId = (id) => {
  const t = String(id ?? "").trim();
  return UUID_RE.test(t) ? t.toLowerCase() : t;
};
var dateOf = (row) => /^\d{4}-\d{2}-\d{2}/.test(String(row?.date || row?.createdAt || "")) ? String(row.date || row.createdAt).slice(0, 10) : "";
function collectProductRefs(data) {
  const refs = /* @__PURE__ */ new Map();
  const round6 = (n) => Math.round(n * 1e6) / 1e6;
  const note = (id, row, item, kind, delta = 0, supply = 0) => {
    const pid = canonicalProductId(id);
    if (!pid) return;
    let info = refs.get(pid);
    if (!info) {
      info = {
        refs: 0,
        name: "",
        nameDate: "",
        nameRank: 0,
        nameAt: "",
        salePrice: 0,
        saleDate: "",
        purchasePrice: 0,
        purchaseDate: "",
        unit: "",
        firstDate: "",
        lastDate: "",
        movementNet: 0,
        hasMovements: false,
        docSupply: 0,
        docNet: 0,
        layerQty: 0,
        openingAdjustNet: 0,
        hasOpeningAdjustments: false
      };
      refs.set(pid, info);
    }
    info.refs += 1;
    if (kind === "movement") {
      info.hasMovements = true;
      const signed = movementSignedQuantity(row);
      if (signed != null) {
        info.movementNet = round6(info.movementNet + signed);
        if (String(row?.type || "") === "opening_adjust") {
          info.openingAdjustNet = round6(info.openingAdjustNet + signed);
        }
        if (String(row?.type || "") === "adjust") {
          info.docNet = round6(info.docNet + signed);
          if (signed > 0) info.docSupply = round6(info.docSupply + signed);
        }
      }
    } else {
      info.docNet = round6(info.docNet + delta);
      info.docSupply = round6(info.docSupply + supply);
      if (kind === "layer") info.layerQty = round6(info.layerQty + Math.max(0, Number(item?.quantity) || 0));
    }
    const date = dateOf(row);
    if (date && (!info.firstDate || date < info.firstDate)) info.firstDate = date;
    if (date && date > info.lastDate) info.lastDate = date;
    const name = String(item?.productName ?? row?.productName ?? "").trim();
    const rank = kind === "movement" || kind === "layer" ? 1 : 2;
    const at = String(row?.createdAt || date || "");
    if (name && (at > info.nameAt || at === info.nameAt && rank >= info.nameRank)) {
      info.name = name;
      info.nameDate = date;
      info.nameRank = rank;
      info.nameAt = at;
    }
    const unit = String(item?.unit ?? "").trim();
    if (unit && !info.unit) info.unit = unit;
    const price = Number(item?.unitPrice);
    if (Number.isFinite(price) && price > 0 && date >= info.saleDate) {
      info.salePrice = price;
      info.saleDate = date;
    }
    const cost = Number(item?.unitCost);
    if (Number.isFinite(cost) && cost > 0 && item?.costUnknown !== true && date >= info.purchaseDate) {
      info.purchasePrice = cost;
      info.purchaseDate = date;
    }
  };
  const qty = (it) => Math.max(0, Number(it?.quantity) || 0);
  const items = (rows, kind, deltaOf) => {
    for (const row of Array.isArray(rows) ? rows : []) {
      for (const it of Array.isArray(row?.items) ? row.items : []) {
        const [delta, supply] = deltaOf(row, it);
        note(it?.productId, row, it, kind, delta, supply);
      }
    }
  };
  items(data?.invoices, "sale", (r, it) => [r?.cancelledAt ? 0 : -qty(it), 0]);
  items(data?.returns, "sale", (r, it) => r?.cancelledAt ? [0, 0] : [qty(it), qty(it)]);
  items(data?.stockReceipts, "purchase", (_r, it) => [qty(it), qty(it)]);
  items(data?.representativeReturns, "other", (r, it) => [r?.cancelledAt ? 0 : -qty(it), 0]);
  for (const m of Array.isArray(data?.stockMovements) ? data.stockMovements : []) {
    note(m?.productId, m, m, "movement");
  }
  for (const l of Array.isArray(data?.inventoryLayers) ? data.inventoryLayers : []) {
    note(l?.productId, l, l, "layer");
  }
  for (const doc of Array.isArray(data?.openingStockDocs) ? data.openingStockDocs : []) {
    const approved = doc?.status === "approved";
    for (const line of Array.isArray(doc?.lines) ? doc.lines : []) {
      note(
        line?.productId,
        doc,
        line,
        "purchase",
        approved ? qty(line) : 0,
        approved ? qty(line) : 0
      );
    }
    for (const adj of Array.isArray(doc?.adjustments) ? doc.adjustments : []) {
      const adjRow = { ...doc, date: adj?.date || doc.date };
      for (const line of Array.isArray(adj?.lines) ? adj.lines : []) {
        note(
          line?.productId,
          adjRow,
          line,
          "purchase",
          approved ? qty(line) : 0,
          approved ? qty(line) : 0
        );
      }
      for (const row of Array.isArray(adj?.stocktake) ? adj.stocktake : []) {
        const diff = Number(row?.diff) || 0;
        note(
          row?.productId,
          adjRow,
          row,
          "purchase",
          approved ? diff : 0,
          approved ? Math.max(0, diff) : 0
        );
      }
    }
  }
  for (const doc of Array.isArray(data?.openingStockDocs) ? data.openingStockDocs : []) {
    for (const adj of Array.isArray(doc?.adjustments) ? doc.adjustments : []) {
      for (const row of [
        ...Array.isArray(adj?.lines) ? adj.lines : [],
        ...Array.isArray(adj?.stocktake) ? adj.stocktake : []
      ]) {
        const info = refs.get(canonicalProductId(row?.productId));
        if (info) info.hasOpeningAdjustments = true;
      }
    }
  }
  return refs;
}
function rewriteProductIds(data, targetOf) {
  let out = data;
  const fixRow = (row) => {
    if (!row || typeof row !== "object") return row;
    const target = targetOf(row.productId);
    return target && target !== row.productId ? { ...row, productId: target } : row;
  };
  const fixItems = (rows) => {
    if (!Array.isArray(rows)) return rows;
    let changed = false;
    const next = rows.map((row) => {
      if (!row || !Array.isArray(row.items)) return row;
      let rowChanged = false;
      const items = row.items.map((it) => {
        const fixed = fixRow(it);
        if (fixed !== it) rowChanged = true;
        return fixed;
      });
      if (rowChanged) {
        changed = true;
        return { ...row, items };
      }
      return row;
    });
    return changed ? next : rows;
  };
  const fixFlat = (rows) => {
    if (!Array.isArray(rows)) return rows;
    let changed = false;
    const next = rows.map((row) => {
      const fixed = fixRow(row);
      if (fixed !== row) changed = true;
      return fixed;
    });
    return changed ? next : rows;
  };
  for (const key of ["invoices", "returns", "stockReceipts", "representativeReturns"]) {
    const next = fixItems(out[key]);
    if (next !== out[key]) out = { ...out, [key]: next };
  }
  for (const key of ["stockMovements", "inventoryLayers"]) {
    const next = fixFlat(out[key]);
    if (next !== out[key]) out = { ...out, [key]: next };
  }
  if (Array.isArray(out.openingStockDocs)) {
    let changed = false;
    const docs = out.openingStockDocs.map((doc) => {
      if (!doc || typeof doc !== "object") return doc;
      let next = doc;
      const lines = fixFlat(doc.lines);
      if (lines !== doc.lines) next = { ...next, lines };
      if (Array.isArray(doc.adjustments)) {
        let adjChanged = false;
        const adjustments = doc.adjustments.map((adj) => {
          if (!adj || typeof adj !== "object") return adj;
          let a = adj;
          const al = fixFlat(adj.lines);
          if (al !== adj.lines) a = { ...a, lines: al };
          const st = fixFlat(adj.stocktake);
          if (st !== adj.stocktake) a = { ...a, stocktake: st };
          if (a !== adj) adjChanged = true;
          return a;
        });
        if (adjChanged) next = { ...next, adjustments };
      }
      if (next !== doc) changed = true;
      return next;
    });
    if (changed) out = { ...out, openingStockDocs: docs };
  }
  return out;
}
function repairOrphanProducts(data) {
  if (!data || typeof data !== "object" || !Array.isArray(data.products)) {
    return { data, repaired: [] };
  }
  const existingByCanonical = /* @__PURE__ */ new Map();
  for (const p of data.products) {
    const exact = String(p?.id ?? "");
    if (exact && !existingByCanonical.has(canonicalProductId(exact))) {
      existingByCanonical.set(canonicalProductId(exact), exact);
    }
  }
  const repaired = [];
  const added = [];
  for (const [pid, info] of collectProductRefs(data)) {
    if (existingByCanonical.has(pid)) continue;
    if (!info.name && !UUID_RE.test(pid)) continue;
    const name = info.name || `\u0635\u0646\u0641 \u0645\u062D\u0630\u0648\u0641 ${pid.slice(0, 8)}`;
    const effectiveMovementNet = info.hasOpeningAdjustments ? Math.round((info.movementNet - info.openingAdjustNet) * 1e6) / 1e6 : info.movementNet;
    const deficit = info.docSupply > 1e-5 && info.docNet < -1e-5 ? info.docNet : info.hasMovements && effectiveMovementNet < -1e-5 && info.docNet <= 1e-5 && info.layerQty <= 1e-5 ? effectiveMovementNet : null;
    added.push({
      id: pid,
      name,
      tradeName: "",
      activeIngredient: "",
      concentration: "",
      company: "",
      unit: info.unit || "\u0648\u062D\u062F\u0629",
      purchasePrice: info.purchasePrice,
      salePrice: info.salePrice,
      minStock: 0,
      // currentStock غائب عمدًا: rebuildMissingStock يعيد بناء
      // الرصيد والطبقات من المستندات/الحركات، لا رقم مخترع هنا —
      // إلا العجز السالب فوق فيُثبَّت كما هو.
      ...deficit != null ? { currentStock: deficit } : {},
      category: "insecticide",
      notes: "\u0623\u064F\u0639\u064A\u062F \u0625\u0646\u0634\u0627\u0624\u0647 \u0639\u0646\u062F \u0627\u0644\u0627\u0633\u062A\u064A\u0631\u0627\u062F \u2014 \u0631\u0627\u062C\u0639 \u0628\u064A\u0627\u0646\u0627\u062A\u0647",
      active: false,
      repairedOrphan: true,
      repairedStockPending: true,
      createdAt: info.firstDate ? `${info.firstDate}T00:00:00.000Z` : "",
      updatedAt: info.lastDate ? `${info.lastDate}T00:00:00.000Z` : ""
    });
    repaired.push({ id: pid, name, refs: info.refs });
  }
  const addedIds = new Set(added.map((p) => p.id));
  const rewritten = rewriteProductIds(data, (raw) => {
    const canonical = canonicalProductId(raw);
    if (!canonical) return null;
    return existingByCanonical.get(canonical) || (addedIds.has(canonical) ? canonical : null);
  });
  if (!added.length) return { data: rewritten, repaired };
  return { data: { ...rewritten, products: [...data.products, ...added] }, repaired };
}
function describeRepairedProducts(repaired) {
  if (!repaired.length) return "";
  const names = repaired.slice(0, 12).map((r) => `\xAB${r.name}\xBB`).join("\u060C ") + (repaired.length > 12 ? ` \u0648\u0643\u0645\u0627\u0646 ${repaired.length - 12}` : "");
  const refs = repaired.reduce((s, r) => s + r.refs, 0);
  return `${repaired.length} \u0635\u0646\u0641 \u0643\u0627\u0646 \u0645\u062D\u0630\u0648\u0641\u064B\u0627 \u0648\u0645\u0633\u062A\u0646\u062F\u0627\u062A\u0647 \u0628\u0627\u0642\u064A\u0629 (${names} \u2014 ${refs} \u0645\u0631\u062C\u0639) \u0623\u064F\u0639\u064A\u062F \u0625\u0646\u0634\u0627\u0624\u0647 \u0645\u062A\u0648\u0642\u0641\u064B\u0627 \u0628\u0646\u0641\u0633 \u0627\u0633\u0645\u0647 \u0648\u0631\u0635\u064A\u062F\u0647 \u0645\u0646 \u0645\u0633\u062A\u0646\u062F\u0627\u062A\u0647\u060C \u0628\u0644\u0627 \u0641\u0642\u062F \u0623\u064A \u0645\u0633\u062A\u0646\u062F. \u0631\u0627\u062C\u0639 \u0628\u064A\u0627\u0646\u0627\u062A\u0647 \u0645\u0646 \u0634\u0627\u0634\u0629 \u0627\u0644\u0623\u0635\u0646\u0627\u0641.`;
}

// src/db/importValidation.ts
var MONEY = "\u0631\u0642\u0645";
var MAX_IMPORT_FILE_BYTES = 256 * 1024 * 1024;
var IMPORT_SECTION_LABELS_AR = {
  customers: "\u0627\u0644\u0639\u0645\u0644\u0627\u0621",
  products: "\u0627\u0644\u0623\u0635\u0646\u0627\u0641",
  invoices: "\u0627\u0644\u0641\u0648\u0627\u062A\u064A\u0631",
  representatives: "\u0627\u0644\u0645\u0646\u062F\u0648\u0628\u064A\u0646",
  collections: "\u0627\u0644\u062A\u062D\u0635\u064A\u0644\u0627\u062A",
  returns: "\u0627\u0644\u0645\u0631\u062A\u062C\u0639\u0627\u062A",
  stockReceipts: "\u0627\u0644\u0627\u0633\u062A\u0644\u0627\u0645\u0627\u062A",
  payments: "\u0627\u0644\u0645\u062F\u0641\u0648\u0639\u0627\u062A",
  stockMovements: "\u062D\u0631\u0643\u0627\u062A \u0627\u0644\u0645\u062E\u0632\u0648\u0646",
  inventoryLayers: "\u0637\u0628\u0642\u0627\u062A \u0627\u0644\u0645\u062E\u0632\u0648\u0646",
  openingStockDocs: "\u0645\u0633\u062A\u0646\u062F\u0627\u062A \u0623\u0648\u0644 \u0627\u0644\u0645\u062F\u0629",
  representativeReturns: "\u0645\u0631\u062A\u062C\u0639\u0627\u062A \u0627\u0644\u0645\u0646\u062F\u0648\u0628\u064A\u0646",
  auditLogs: "\u0633\u062C\u0644 \u0627\u0644\u062A\u0639\u062F\u064A\u0644\u0627\u062A",
  expenses: "\u0627\u0644\u0645\u0635\u0631\u0648\u0641\u0627\u062A",
  customerSettlements: "\u062A\u0633\u0648\u064A\u0627\u062A \u0627\u0644\u0639\u0645\u0644\u0627\u0621",
  requestLedger: "\u0633\u062C\u0644 \u0645\u0646\u0639 \u0627\u0644\u062A\u0643\u0631\u0627\u0631",
  settings: "\u0627\u0644\u0625\u0639\u062F\u0627\u062F\u0627\u062A",
  license: "\u0627\u0644\u062A\u0631\u062E\u064A\u0635",
  deviceState: "\u062D\u0627\u0644\u0629 \u0627\u0644\u062C\u0647\u0627\u0632"
};
var sectionLabelAr = (key) => IMPORT_SECTION_LABELS_AR[key] || "\u0642\u0633\u0645 \u0628\u064A\u0627\u0646\u0627\u062A";
var FIELD_LABELS_AR = {
  subtotal: "\u0645\u062C\u0645\u0648\u0639 \u0627\u0644\u0628\u0646\u0648\u062F",
  discount: "\u0627\u0644\u062E\u0635\u0645",
  total: "\u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A",
  paid: "\u0627\u0644\u0645\u062F\u0641\u0648\u0639",
  totalCost: "\u0627\u0644\u062A\u0643\u0644\u0641\u0629",
  refundAmount: "\u0627\u0644\u0645\u0628\u0644\u063A \u0627\u0644\u0645\u0631\u062F\u0648\u062F",
  totalValue: "\u0627\u0644\u0642\u064A\u0645\u0629 \u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A\u0629",
  paidAmount: "\u0627\u0644\u0645\u062F\u0641\u0648\u0639",
  costUnknownQty: "\u0643\u0645\u064A\u0629 \u0627\u0644\u062A\u0643\u0644\u0641\u0629 \u063A\u064A\u0631 \u0627\u0644\u0645\u0639\u0631\u0648\u0641\u0629",
  overpaidGap: "\u0641\u0631\u0642 \u0627\u0644\u062F\u0641\u0639 \u0627\u0644\u0632\u0627\u0626\u062F",
  approvedValue: "\u0627\u0644\u0642\u064A\u0645\u0629 \u0627\u0644\u0645\u0639\u062A\u0645\u062F\u0629",
  openingBalance: "\u0627\u0644\u0631\u0635\u064A\u062F \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A",
  purchasePrice: "\u0633\u0639\u0631 \u0627\u0644\u0634\u0631\u0627\u0621",
  salePrice: "\u0633\u0639\u0631 \u0627\u0644\u0628\u064A\u0639",
  currentStock: "\u0627\u0644\u0645\u062E\u0632\u0648\u0646 \u0627\u0644\u062D\u0627\u0644\u064A",
  minStock: "\u062D\u062F \u0627\u0644\u062A\u0646\u0628\u064A\u0647",
  quantity: "\u0627\u0644\u0643\u0645\u064A\u0629",
  unitCost: "\u0627\u0644\u062A\u0643\u0644\u0641\u0629",
  amount: "\u0627\u0644\u0645\u0628\u0644\u063A"
};
var fieldAr = (f) => FIELD_LABELS_AR[f] || "\u0642\u064A\u0645\u0629 \u0631\u0642\u0645\u064A\u0629";
function approxSerializedBytes(input, cap) {
  let total = 0;
  const stack = [input];
  while (stack.length) {
    const v = stack.pop();
    if (typeof v === "string") total += v.length + 2;
    else if (typeof v === "number" || typeof v === "boolean") total += 12;
    else if (Array.isArray(v)) {
      total += 2;
      for (const x of v) stack.push(x);
    } else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        total += k.length + 4;
        stack.push(x);
      }
    }
    if (total > cap) return total;
  }
  return total;
}
var importFileTooLarge = (bytes) => Number.isFinite(bytes) && bytes > MAX_IMPORT_FILE_BYTES;
var importTooLargeMessage = (bytes) => `\u0627\u0644\u0645\u0644\u0641 \u0643\u0628\u064A\u0631 \u062C\u062F\u0627\u064B (${Math.round(bytes / 1024 / 1024)} \u0645\u064A\u062C\u0627) \u2014 \u0627\u0644\u062D\u062F \u0627\u0644\u0623\u0642\u0635\u0649 ${MAX_IMPORT_FILE_BYTES / 1024 / 1024} \u0645\u064A\u062C\u0627. \u062F\u0647 \u063A\u0627\u0644\u0628\u0627\u064B \u0645\u0634 \u0645\u0644\u0641 \u0646\u0633\u062E\u0629 \u0645\u0646 \u0627\u0644\u0628\u0631\u0646\u0627\u0645\u062C.`;
var DECIMAL_TEXT = /^[+-]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?([eE][+-]?\d+)?$/;
function parseImportNumber(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!DECIMAL_TEXT.test(t)) return null;
  const n = Number(t.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}
function numOrNull(v) {
  if (v == null || v === "") return null;
  return parseImportNumber(v);
}
var importValueLabel = (v) => typeof v === "number" && !Number.isFinite(v) || String(v) === "Infinity" || String(v) === "-Infinity" ? "\u0631\u0642\u0645 \u0643\u0628\u064A\u0631 \u062C\u062F\u064B\u0627" : String(v);
var TOTAL_TOLERANCE = 0.01;
function checkTotalMatches(problems, path, label, declared, computed) {
  if (declared == null || computed == null) return;
  if (Math.abs(declared - computed) > TOTAL_TOLERANCE + 1e-9) {
    problems.push({
      path,
      message: `${label}: \u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0645\u0643\u062A\u0648\u0628 (${declared}) \u0645\u0634 \u0645\u062C\u0645\u0648\u0639 \u0628\u0646\u0648\u062F\u0647 (${Math.round(computed * 100) / 100}) \u2014 \u0627\u0644\u0641\u0631\u0642 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0642\u0631\u0634`
    });
  }
}
var isNumericLike = (v) => parseImportNumber(v) != null;
function needNonNegative(problems, row, path, field, label) {
  const v = row?.[field];
  if (v == null) return;
  const n = parseImportNumber(v);
  if (n != null && n < 0) problems.push({ path: `${path}.${field}`, message: `${label} \u0633\u0627\u0644\u0628 (${n}) \u2014 \u0645\u0631\u0641\u0648\u0636` });
}
function needNumber(problems, row, path, field, label) {
  const v = row?.[field];
  if (v === null) {
    problems.push({ path: `${path}.${field}`, message: `${label}: \u0627\u0644\u0642\u064A\u0645\u0629 null \u2014 \u062D\u0642\u0644 \u0641\u0644\u0648\u0633 \u0641\u0627\u0636\u064A \u0628\u064A\u062A\u0635\u0641\u0651\u0631 \u0628\u0635\u0645\u062A\u060C \u0645\u0631\u0641\u0648\u0636` });
    return;
  }
  if (v === void 0) return;
  if (!isNumericLike(v)) problems.push({ path: `${path}.${field}`, message: `${label} \xAB${importValueLabel(v)}\xBB \u0645\u0634 ${MONEY}` });
}
function needRequiredMoney(problems, row, path, field, label) {
  const v = row?.[field];
  if (v == null || v === "") {
    problems.push({ path: `${path}.${field}`, message: `${label}: \u0645\u0641\u064A\u0634 \u0642\u064A\u0645\u0629 \u2014 \u062D\u0642\u0644 \u0641\u0644\u0648\u0633 \u0645\u0637\u0644\u0648\u0628 \u0641\u0627\u0636\u064A \u0628\u064A\u062A\u0635\u0641\u0651\u0631 \u0628\u0635\u0645\u062A\u060C \u0645\u0631\u0641\u0648\u0636` });
    return;
  }
  if (!isNumericLike(v)) problems.push({ path: `${path}.${field}`, message: `${label} \xAB${importValueLabel(v)}\xBB \u0645\u0634 ${MONEY}` });
}
function needRequiredNonNegative(problems, row, path, field, label, opts = {}) {
  const v = row?.[field];
  if (v == null) {
    if (!opts.allowNull) problems.push({ path: `${path}.${field}`, message: `${label}: \u0645\u0641\u064A\u0634 \u0642\u064A\u0645\u0629 \u2014 \u0627\u0644\u062D\u0642\u0644 \u0627\u0644\u0641\u0627\u0636\u064A \u0628\u064A\u0643\u0633\u0631 \u0627\u0644\u062D\u0633\u0627\u0628` });
    return;
  }
  const n = numOrNull(v);
  if (n == null) {
    problems.push({ path: `${path}.${field}`, message: `${label} \xAB${importValueLabel(v)}\xBB \u0645\u0634 ${MONEY}` });
    return;
  }
  if (n < 0) problems.push({ path: `${path}.${field}`, message: `${label} \u0633\u0627\u0644\u0628 (${n}) \u2014 \u0645\u0631\u0641\u0648\u0636` });
}
function needDate(problems, row, path, label) {
  const v = row?.date;
  if (v == null || v === "") {
    problems.push({ path: `${path}.date`, message: `${label}: \u0645\u0641\u064A\u0634 \u062A\u0627\u0631\u064A\u062E \u2014 \u0627\u0644\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0641\u0627\u0636\u064A \u0628\u064A\u0643\u0633\u0631 \u062A\u0631\u062A\u064A\u0628 \u0627\u0644\u0642\u0648\u0627\u064A\u0645` });
    return;
  }
  if (!normalizeDateStr(v)) {
    problems.push({ path: `${path}.date`, message: `${label}: \u0627\u0644\u062A\u0627\u0631\u064A\u062E \xAB${String(v)}\xBB \u0645\u0634 \u062A\u0627\u0631\u064A\u062E \u062D\u0642\u064A\u0642\u064A` });
  }
}
function needItems(problems, row, path, label) {
  if (row?.items !== void 0 && !Array.isArray(row.items)) {
    problems.push({ path: `${path}.items`, message: `${label}: \u0627\u0644\u0628\u0646\u0648\u062F \u0641\u064A \u0627\u0644\u0645\u0644\u0641 \u0645\u0634 \u0642\u0627\u0626\u0645\u0629 \u2014 \u0634\u0643\u0644 \u0627\u0644\u0628\u0646\u0648\u062F \u062A\u0627\u0644\u0641\u060C \u0645\u0631\u0641\u0648\u0636` });
    return;
  }
  if (!Array.isArray(row?.items) || row.items.length === 0) {
    problems.push({ path: `${path}.items`, message: `${label} \u0628\u0644\u0627 \u0628\u0646\u0648\u062F \u2014 \u0645\u0641\u064A\u0634 \u0635\u0646\u0641 \u0648\u0627\u062D\u062F \u0641\u064A\u0647\u0627` });
  }
}
function itemsOf(row) {
  return Array.isArray(row?.items) ? row.items : [];
}
function rowName(row, index, label) {
  const id = row?.number || row?.id;
  return id ? `${label} ${id}` : `${label} \u0631\u0642\u0645 ${index + 1}`;
}
function importAliasProblems(input) {
  const problems = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) return problems;
  for (const key of ["openingInventoryDocs", "openingInventoryAdjustments"]) {
    if (input[key] !== void 0 && !Array.isArray(input[key])) {
      problems.push({ path: key, message: `\u0642\u0633\u0645 \u0645\u0633\u062A\u0646\u062F\u0627\u062A \u0623\u0648\u0644 \u0627\u0644\u0645\u062F\u0629 \u0641\u064A \u0627\u0644\u0645\u0644\u0641 \u0645\u0634 \u0642\u0627\u0626\u0645\u0629 \u2014 \u0634\u0643\u0644 \u0627\u0644\u0642\u0633\u0645 \u062A\u0627\u0644\u0641\u060C \u0645\u0631\u0641\u0648\u0636` });
    }
  }
  const checkLink = (rows, section, label) => {
    if (!Array.isArray(rows)) return;
    rows.forEach((row, i) => {
      const a = row?.receiptId == null ? "" : String(row.receiptId);
      const b = row?.stockReceiptId == null ? "" : String(row.stockReceiptId);
      if (a && b && a !== b) {
        problems.push({
          path: `${section}[${i}].stockReceiptId`,
          message: `${label} \u0645\u0631\u0628\u0648\u0637 \u0628\u0627\u0633\u062A\u0644\u0627\u0645\u064A\u0646 \u0645\u062E\u062A\u0644\u0641\u064A\u0646 \u0641\u064A \u0646\u0641\u0633 \u0627\u0644\u0635\u0641 (\xAB${a}\xBB \u0648\xAB${b}\xBB) \u2014 \u0645\u0631\u0641\u0648\u0636 \u0644\u062D\u062F \u0645\u0627 \u064A\u062A\u0635\u0644\u0651\u062D \u0627\u0644\u0631\u0628\u0637`
        });
      }
    });
  };
  checkLink(input.payments, "payments", "\u062F\u0641\u0639\u0629");
  checkLink(input.representativeReturns, "representativeReturns", "\u0645\u0631\u062A\u062C\u0639 \u0645\u0646\u062F\u0648\u0628");
  checkLink(input.inventoryLayers, "inventoryLayers", "\u0637\u0628\u0642\u0629 \u0645\u062E\u0632\u0648\u0646");
  const docs = [
    ...Array.isArray(input.openingStockDocs) ? input.openingStockDocs : [],
    ...Array.isArray(input.openingInventoryDocs) ? input.openingInventoryDocs : []
  ];
  const docIds = new Set(docs.map((d) => String(d?.id ?? "")));
  if (Array.isArray(input.openingInventoryAdjustments)) {
    input.openingInventoryAdjustments.forEach((adj, i) => {
      const ref = adj?.docId ?? adj?.openingDocId ?? adj?.openingStockDocId ?? adj?.openingInventoryDocId;
      if (!ref || !docIds.has(String(ref))) {
        problems.push({
          path: `openingInventoryAdjustments[${i}]`,
          message: `\u062A\u0633\u0648\u064A\u0629 \u0623\u0648\u0644 \u0645\u062F\u0629 \u0645\u0634 \u0645\u0631\u0628\u0648\u0637\u0629 \u0628\u0645\u0633\u062A\u0646\u062F \u0623\u0648\u0644 \u0645\u062F\u0629 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0627\u0644\u0645\u0644\u0641 \u2014 \u0645\u0631\u0641\u0648\u0636\u0629 \u0628\u062F\u0644 \u0645\u0627 \u062A\u0636\u064A\u0639 \u0623\u0648 \u062A\u062A\u062E\u0645\u0651\u0646`
        });
      }
    });
  }
  return problems;
}
function normalizeImportAliases(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  const d = { ...input };
  const canonLink = (rows) => Array.isArray(rows) ? rows.map((row) => {
    if (!row || typeof row !== "object") return row;
    const ref = row.receiptId ?? row.stockReceiptId;
    if (ref == null || ref === "") return row;
    const { stockReceiptId: _alias, ...rest } = row;
    return { ...rest, receiptId: ref };
  }) : rows;
  d.payments = canonLink(d.payments);
  d.representativeReturns = canonLink(d.representativeReturns);
  d.inventoryLayers = canonLink(d.inventoryLayers);
  const aliasDocs = Array.isArray(d.openingInventoryDocs) ? d.openingInventoryDocs : null;
  if (aliasDocs) {
    const base = Array.isArray(d.openingStockDocs) ? d.openingStockDocs : [];
    const seen = new Set(base.map((x) => JSON.stringify(x)));
    d.openingStockDocs = [...base, ...aliasDocs.filter((x) => !seen.has(JSON.stringify(x)))];
    delete d.openingInventoryDocs;
  }
  if (Array.isArray(d.openingInventoryAdjustments)) {
    const adjs = d.openingInventoryAdjustments;
    if (adjs.length && Array.isArray(d.openingStockDocs)) {
      d.openingStockDocs = d.openingStockDocs.map((doc) => {
        const mine = adjs.filter((a) => String(a?.docId ?? a?.openingDocId ?? a?.openingStockDocId ?? a?.openingInventoryDocId ?? "") === String(doc?.id ?? ""));
        if (!mine.length) return doc;
        const existing = Array.isArray(doc.adjustments) ? doc.adjustments : [];
        const seen = new Set(existing.map((x) => JSON.stringify(x)));
        const add = mine.map((a) => {
          const { docId, openingDocId, openingStockDocId, openingInventoryDocId, ...rest } = a;
          return rest;
        }).filter((x) => !seen.has(JSON.stringify(x)));
        return { ...doc, adjustments: [...existing, ...add] };
      });
    }
    if (!adjs.length || Array.isArray(d.openingStockDocs)) delete d.openingInventoryAdjustments;
  }
  if (Array.isArray(d.customerSettlements) && Array.isArray(d.invoices)) {
    const invById = new Map(d.invoices.map((inv) => [String(inv?.id), inv]));
    let repaired = 0;
    d.customerSettlements = d.customerSettlements.map((s) => {
      if (!s?.invoiceId) return s;
      const inv = invById.get(String(s.invoiceId));
      if (!inv) return s;
      const cross = String(inv.customerId) !== String(s.customerId);
      const early = s?.date && inv?.date && String(s.date).slice(0, 10) < String(inv.date).slice(0, 10);
      if (cross || early) {
        repaired++;
        const { invoiceId: _i, invoiceNumber: _n, ...rest } = s;
        return rest;
      }
      if (s.invoiceNumber != null && String(s.invoiceNumber) !== String(inv.number ?? "")) {
        repaired++;
        return { ...s, invoiceNumber: String(inv.number ?? "") };
      }
      return s;
    });
    if (repaired) d.__settlementLinksRepaired = repaired;
  }
  return d;
}
function remappedForValidation(d) {
  const norm = (v) => String(v || "").trim().replace(/\s+/g, " ");
  const pick = (list, id, name) => {
    if (id && list.some((x) => x?.id === id)) return id;
    const wanted = norm(name);
    if (!wanted) return id;
    const matches = list.filter((x) => norm(x?.name) === wanted);
    return matches.length === 1 ? matches[0].id : id;
  };
  const customers = Array.isArray(d.customers) ? d.customers : [];
  const reps = Array.isArray(d.representatives) ? d.representatives : [];
  const fix = (rows, list, idField, nameField) => Array.isArray(rows) ? rows.map((row) => {
    if (!row || typeof row !== "object") return row;
    const next = pick(list, row[idField], row[nameField]);
    return next && next !== row[idField] ? { ...row, [idField]: next } : row;
  }) : rows;
  return {
    ...d,
    invoices: fix(d.invoices, customers, "customerId", "customerName"),
    returns: fix(d.returns, customers, "customerId", "customerName"),
    collections: fix(d.collections, customers, "customerId", "customerName"),
    customerSettlements: fix(d.customerSettlements, customers, "customerId", "customerName"),
    stockReceipts: fix(d.stockReceipts, reps, "representativeId", "representativeName"),
    representativeReturns: fix(d.representativeReturns, reps, "representativeId", "representativeName"),
    payments: fix(d.payments, reps, "representativeId", "representativeName")
  };
}
function validateImportData(input) {
  const problems = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return [{ path: "(\u0627\u0644\u0645\u0644\u0641)", message: "\u0627\u0644\u0645\u0644\u0641 \u0645\u0634 \u0643\u0627\u0626\u0646 \u0628\u064A\u0627\u0646\u0627\u062A \u0635\u0627\u0644\u062D" }];
  }
  const approxBytes = approxSerializedBytes(input, MAX_IMPORT_FILE_BYTES);
  if (importFileTooLarge(approxBytes)) {
    return [{ path: "(\u0627\u0644\u0645\u0644\u0641)", message: importTooLargeMessage(approxBytes) }];
  }
  if (input.customers !== void 0 && !Array.isArray(input.customers)) {
    return [{ path: "customers", message: "\u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0639\u0645\u0644\u0627\u0621 \u0641\u064A \u0627\u0644\u0645\u0644\u0641 \u0645\u0634 \u0642\u0627\u0626\u0645\u0629" }];
  }
  problems.push(...importAliasProblems(input));
  {
    const stack = [input];
    const seen = /* @__PURE__ */ new Set();
    let guard = 0;
    while (stack.length && guard++ < 2e5) {
      const v = stack.pop();
      if (!v || typeof v !== "object" || seen.has(v)) continue;
      seen.add(v);
      for (const k of Object.keys(v)) {
        if (k === "__proto__" || k === "constructor" || k === "prototype") {
          problems.push({ path: k, message: `\u0627\u0644\u0645\u0644\u0641 \u0641\u064A\u0647 \u0645\u0641\u062A\u0627\u062D \u062E\u0627\u0635 \xAB${k}\xBB \u2014 \u0645\u0631\u0641\u0648\u0636 \u0644\u062D\u0645\u0627\u064A\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A` });
        } else stack.push(v[k]);
      }
    }
  }
  input = normalizeImportAliases(input);
  const anySection = [
    "customers",
    "products",
    "invoices",
    "representatives",
    "collections",
    "returns",
    "stockReceipts",
    "payments",
    "expenses",
    "representativeReturns",
    "openingStockDocs",
    "inventoryLayers",
    "stockMovements",
    "auditLogs",
    "customerSettlements",
    "requestLedger"
  ].some((k) => Array.isArray(input[k]));
  if (!anySection) {
    return [{ path: "(\u0627\u0644\u0645\u0644\u0641)", message: "\u0627\u0644\u0645\u0644\u0641 \u0644\u0627 \u064A\u062D\u062A\u0648\u064A \u0623\u064A \u0642\u0633\u0645 \u0628\u064A\u0627\u0646\u0627\u062A" }];
  }
  const remapped = remappedForValidation(input);
  const SECTION_KEYS = [
    "customers",
    "products",
    "invoices",
    "representatives",
    "collections",
    "returns",
    "stockReceipts",
    "payments",
    "stockMovements",
    "inventoryLayers",
    "openingStockDocs",
    "representativeReturns",
    "auditLogs",
    "expenses",
    "customerSettlements",
    "requestLedger"
  ];
  const d = { ...remapped };
  for (const key of SECTION_KEYS) {
    if (d[key] !== void 0 && !Array.isArray(d[key])) {
      problems.push({
        path: key,
        message: `\u0642\u0633\u0645 ${sectionLabelAr(key)} \u0641\u064A \u0627\u0644\u0645\u0644\u0641 \u0645\u0634 \u0642\u0627\u0626\u0645\u0629 \u2014 \u0634\u0643\u0644 \u0627\u0644\u0642\u0633\u0645 \u062A\u0627\u0644\u0641\u060C \u0645\u0631\u0641\u0648\u0636`
      });
      d[key] = [];
    }
  }
  const productIds = new Set((d.products || []).map((p2) => String(p2?.id ?? "")));
  const productsInFile = Array.isArray(input.products);
  const productOrphan = (id) => productsInFile && !!id && !productIds.has(String(id));
  const repIds = new Set((d.representatives || []).map((r2) => String(r2?.id ?? "")));
  const repsInFile = Array.isArray(input.representatives);
  const repOrphan = (id) => repsInFile && !!id && !repIds.has(String(id));
  const receiptIds = new Set((d.stockReceipts || []).map((s2) => String(s2?.id ?? "")));
  {
    const ID_LISTS = [
      ["customers", "\u0639\u0645\u064A\u0644"],
      ["products", "\u0635\u0646\u0641"],
      ["invoices", "\u0641\u0627\u062A\u0648\u0631\u0629"],
      ["collections", "\u062A\u062D\u0635\u064A\u0644"],
      ["customerSettlements", "\u062A\u0633\u0648\u064A\u0629 \u0639\u0645\u064A\u0644"],
      ["returns", "\u0645\u0631\u062A\u062C\u0639"],
      ["stockReceipts", "\u0627\u0633\u062A\u0644\u0627\u0645"],
      ["payments", "\u062F\u0641\u0639\u0629"],
      ["representatives", "\u0645\u0646\u062F\u0648\u0628"],
      ["inventoryLayers", "\u0637\u0628\u0642\u0629 \u0645\u062E\u0632\u0648\u0646"]
    ];
    const DUP_ONLY_LISTS = [
      ["expenses", "\u0645\u0635\u0631\u0648\u0641"],
      ["representativeReturns", "\u0645\u0631\u062A\u062C\u0639 \u0645\u0646\u062F\u0648\u0628"],
      ["stockMovements", "\u062D\u0631\u0643\u0629 \u0645\u062E\u0632\u0648\u0646"],
      ["openingStockDocs", "\u0645\u0633\u062A\u0646\u062F \u0623\u0648\u0644 \u0645\u062F\u0629"],
      ["auditLogs", "\u0633\u062C\u0644 \u062A\u062F\u0642\u064A\u0642"]
    ];
    for (const [key, label] of DUP_ONLY_LISTS) {
      const rows = Array.isArray(d[key]) ? d[key] : [];
      const seen = /* @__PURE__ */ new Set();
      rows.forEach((row, i) => {
        const id = row?.id == null ? "" : String(row.id);
        if (!id) return;
        const canonical = canonicalProductId(id);
        if (seen.has(canonical)) {
          problems.push({ path: `${key}[${i}]`, message: `${label} \u0628\u0645\u0639\u0631\u0651\u0641 \u0645\u0643\u0631\u0631 \xAB${id}\xBB` });
        } else seen.add(canonical);
      });
    }
    for (const [key, label] of ID_LISTS) {
      const rows = Array.isArray(d[key]) ? d[key] : [];
      const seen = /* @__PURE__ */ new Map();
      rows.forEach((row, i) => {
        const id = row?.id == null ? "" : String(row.id);
        if (!id) {
          problems.push({ path: `${key}[${i}]`, message: `${label} \u0628\u062F\u0648\u0646 \u0645\u0639\u0631\u0651\u0641` });
          return;
        }
        const canonical = canonicalProductId(id);
        if (seen.has(canonical)) {
          problems.push({ path: `${key}[${i}]`, message: `${label} \u0628\u0645\u0639\u0631\u0651\u0641 \u0645\u0643\u0631\u0631 \xAB${id}\xBB (\u0623\u0648\u0644 \u0645\u0631\u0629 \u0641\u064A ${key}[${seen.get(canonical)}])` });
        } else seen.set(canonical, i);
      });
    }
    const customerIds = new Set((d.customers || []).map((c) => String(c?.id ?? "")));
    const invoiceIds = new Set((d.invoices || []).map((i2) => String(i2?.id ?? "")));
    {
      const byNumber = /* @__PURE__ */ new Map();
      (d.invoices || []).forEach((inv, i) => {
        const num = String(inv?.number ?? "").trim();
        if (!num) return;
        const key = num.toUpperCase();
        if (byNumber.has(key)) {
          problems.push({
            path: `invoices[${i}].number`,
            message: `\u0631\u0642\u0645 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \xAB${num}\xBB \u0645\u0643\u0631\u0631 \u0641\u064A \u0627\u0644\u0645\u0644\u0641 (\u0641\u0627\u062A\u0648\u0631\u0629 \u0631\u0642\u0645 ${byNumber.get(key) + 1} \u0648\u0641\u0627\u062A\u0648\u0631\u0629 \u0631\u0642\u0645 ${i + 1}) \u2014 \u0645\u0631\u0641\u0648\u0636`
          });
        } else byNumber.set(key, i);
      });
    }
    (d.invoices || []).forEach((inv, i) => {
      if (inv?.customerId && !customerIds.has(String(inv.customerId))) {
        problems.push({ path: `invoices[${i}]`, message: `${rowName(inv, i, "\u0641\u0627\u062A\u0648\u0631\u0629")}: \u0627\u0644\u0639\u0645\u064A\u0644 \xAB${inv.customerId}\xBB \u0645\u0634 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0639\u0645\u0644\u0627\u0621` });
      }
    });
    (d.collections || []).forEach((c, i) => {
      const amt = Number(c?.amount);
      if (Number.isFinite(amt) && amt < 0) {
        problems.push({ path: `collections[${i}]`, message: `${rowName(c, i, "\u062A\u062D\u0635\u064A\u0644")}: \u0645\u0628\u0644\u063A \u0633\u0627\u0644\u0628 (${amt})` });
      }
      if (c?.invoiceId && !invoiceIds.has(String(c.invoiceId))) {
        problems.push({ path: `collections[${i}]`, message: `${rowName(c, i, "\u062A\u062D\u0635\u064A\u0644")}: \u0645\u0631\u0628\u0648\u0637 \u0628\u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0634 \u0645\u0648\u062C\u0648\u062F\u0629 \xAB${c.invoiceId}\xBB` });
      }
      if (c?.customerId && !customerIds.has(String(c.customerId))) {
        problems.push({ path: `collections[${i}]`, message: `${rowName(c, i, "\u062A\u062D\u0635\u064A\u0644")}: \u0627\u0644\u0639\u0645\u064A\u0644 \xAB${c.customerId}\xBB \u0645\u0634 \u0645\u0648\u062C\u0648\u062F` });
      }
    });
    const invoiceById = new Map((d.invoices || []).map((inv) => [String(inv?.id), inv]));
    (d.customerSettlements || []).forEach((s, i) => {
      const amt = parseImportNumber(s?.amount);
      if (amt == null || amt <= 0) {
        problems.push({ path: `customerSettlements[${i}]`, message: `${rowName(s, i, "\u062A\u0633\u0648\u064A\u0629 \u0639\u0645\u064A\u0644")}: \u0645\u0628\u0644\u063A \u0627\u0644\u062A\u0633\u0648\u064A\u0629 \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631 (${s?.amount})` });
      } else if (Math.abs(amt * 100 - Math.round(amt * 100)) > 1e-4) {
        problems.push({ path: `customerSettlements[${i}]`, message: `${rowName(s, i, "\u062A\u0633\u0648\u064A\u0629 \u0639\u0645\u064A\u0644")}: \u0645\u0628\u0644\u063A \u0627\u0644\u062A\u0633\u0648\u064A\u0629 \u0628\u062E\u0627\u0646\u062A\u064A\u0646 \u0639\u0634\u0631\u064A\u062A\u064A\u0646 \u0628\u0633 (${s?.amount})` });
      } else if (amt > 1e9) {
        problems.push({ path: `customerSettlements[${i}]`, message: `${rowName(s, i, "\u062A\u0633\u0648\u064A\u0629 \u0639\u0645\u064A\u0644")}: \u0645\u0628\u0644\u063A \u0627\u0644\u062A\u0633\u0648\u064A\u0629 \u0641\u0648\u0642 \u0627\u0644\u062D\u062F \u0627\u0644\u0645\u0633\u0645\u0648\u062D (${s?.amount})` });
      }
      if (!s?.customerId || !customerIds.has(String(s.customerId))) {
        problems.push({ path: `customerSettlements[${i}]`, message: `${rowName(s, i, "\u062A\u0633\u0648\u064A\u0629 \u0639\u0645\u064A\u0644")}: \u0627\u0644\u0639\u0645\u064A\u0644 \xAB${s?.customerId ?? ""}\xBB \u0645\u0634 \u0645\u0648\u062C\u0648\u062F` });
      }
      if (s?.invoiceId && !invoiceIds.has(String(s.invoiceId))) {
        problems.push({ path: `customerSettlements[${i}]`, message: `${rowName(s, i, "\u062A\u0633\u0648\u064A\u0629 \u0639\u0645\u064A\u0644")}: \u0645\u0631\u0628\u0648\u0637\u0629 \u0628\u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0634 \u0645\u0648\u062C\u0648\u062F\u0629 \xAB${s.invoiceId}\xBB` });
      } else if (s?.invoiceId) {
        const inv = invoiceById.get(String(s.invoiceId));
        if (inv && String(inv.customerId) !== String(s.customerId)) {
          problems.push({ path: `customerSettlements[${i}]`, message: `${rowName(s, i, "\u062A\u0633\u0648\u064A\u0629 \u0639\u0645\u064A\u0644")}: \u0645\u0631\u0628\u0648\u0637\u0629 \u0628\u0641\u0627\u062A\u0648\u0631\u0629 \u0639\u0645\u064A\u0644 \u062A\u0627\u0646\u064A \u2014 \u0627\u0644\u0631\u0628\u0637 \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0646\u0641\u0633 \u0627\u0644\u0639\u0645\u064A\u0644` });
        }
        if (inv && s?.invoiceNumber != null && String(s.invoiceNumber) !== String(inv.number ?? "")) {
          problems.push({ path: `customerSettlements[${i}]`, message: `${rowName(s, i, "\u062A\u0633\u0648\u064A\u0629 \u0639\u0645\u064A\u0644")}: \u0631\u0642\u0645 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0645\u0631\u0628\u0648\u0637\u0629 (${s.invoiceNumber}) \u0645\u0634 \u0645\u0637\u0627\u0628\u0642 \u0644\u0631\u0642\u0645\u0647\u0627 \u0627\u0644\u062D\u0642\u064A\u0642\u064A (${inv.number})` });
        }
        if (inv && s?.date && inv?.date && String(s.date).slice(0, 10) < String(inv.date).slice(0, 10)) {
          problems.push({ path: `customerSettlements[${i}]`, message: `${rowName(s, i, "\u062A\u0633\u0648\u064A\u0629 \u0639\u0645\u064A\u0644")}: \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u062A\u0633\u0648\u064A\u0629 \u0642\u0628\u0644 \u062A\u0627\u0631\u064A\u062E \u0641\u0627\u062A\u0648\u0631\u062A\u0647\u0627 \u0627\u0644\u0645\u0631\u0628\u0648\u0637\u0629` });
        }
      }
    });
    (d.returns || []).forEach((r, i) => {
      if (r?.customerId && !customerIds.has(String(r.customerId))) {
        problems.push({ path: `returns[${i}]`, message: `${rowName(r, i, "\u0645\u0631\u062A\u062C\u0639")}: \u0627\u0644\u0639\u0645\u064A\u0644 \xAB${r.customerId}\xBB \u0645\u0634 \u0645\u0648\u062C\u0648\u062F` });
      }
      if (r?.invoiceId && !invoiceIds.has(String(r.invoiceId)) && !(r.cancelledAt && r.invoiceDeleted)) {
        problems.push({ path: `returns[${i}]`, message: `${rowName(r, i, "\u0645\u0631\u062A\u062C\u0639")}: \u0645\u0631\u0628\u0648\u0637 \u0628\u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0634 \u0645\u0648\u062C\u0648\u062F\u0629 \xAB${r.invoiceId}\xBB` });
      }
    });
  }
  (d.invoices || []).forEach((inv, i) => {
    const path = `invoices[${i}]`;
    const label = rowName(inv, i, "\u0641\u0627\u062A\u0648\u0631\u0629");
    needDate(problems, inv, path, label);
    needItems(problems, inv, path, label);
    for (const f of ["subtotal", "discount", "paid"]) needNumber(problems, inv, path, f, `${label}: ${fieldAr(f)}`);
    needRequiredMoney(problems, inv, path, "total", `${label}: \u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A`);
    for (const f of ["subtotal", "discount", "total", "paid"]) needNonNegative(problems, inv, path, f, `${label}: ${fieldAr(f)}`);
    itemsOf(inv).forEach((it, j) => {
      const ip = `${path}.items[${j}]`;
      const il = `${label}\u060C \u0628\u0646\u062F ${j + 1}`;
      needRequiredNonNegative(problems, it, ip, "quantity", `${il}: \u0627\u0644\u0643\u0645\u064A\u0629`);
      needRequiredNonNegative(problems, it, ip, "unitPrice", `${il}: \u0627\u0644\u0633\u0639\u0631`);
      needNumber(problems, it, ip, "total", `${il}: \u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A`);
      needNonNegative(problems, it, ip, "total", `${il}: \u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A`);
      {
        const q = numOrNull(it?.quantity);
        const pr = numOrNull(it?.unitPrice);
        const t = numOrNull(it?.total);
        if (q != null && pr != null && t != null) {
          checkTotalMatches(problems, `${ip}.total`, il, t, q * pr);
        }
      }
      if (productOrphan(it?.productId)) {
        problems.push({ path: `${ip}.productId`, message: `${il}: \u0627\u0644\u0635\u0646\u0641 \xAB${it.productId}\xBB \u0645\u0634 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0623\u0635\u0646\u0627\u0641` });
      }
    });
    {
      const items = Array.isArray(inv?.items) ? inv.items : [];
      const lineValues = items.map((it) => {
        const t = numOrNull(it?.total);
        if (t != null) return t;
        const q = numOrNull(it?.quantity);
        const p = numOrNull(it?.unitPrice);
        return q != null && p != null ? q * p : null;
      });
      const itemsSum = items.length && lineValues.every((v) => v != null) ? lineValues.reduce((s, v) => s + v, 0) : null;
      const subtotal = numOrNull(inv?.subtotal);
      const discount = numOrNull(inv?.discount);
      const total = numOrNull(inv?.total);
      checkTotalMatches(problems, `${path}.subtotal`, `${label}: \u0645\u062C\u0645\u0648\u0639 \u0627\u0644\u0628\u0646\u0648\u062F`, subtotal, itemsSum);
      if (subtotal != null && discount != null && discount > subtotal + TOTAL_TOLERANCE + 1e-9) {
        problems.push({ path: `${path}.discount`, message: `${label}: \u0627\u0644\u062E\u0635\u0645 (${discount}) \u0623\u0643\u0628\u0631 \u0645\u0646 \u0645\u062C\u0645\u0648\u0639 \u0627\u0644\u0628\u0646\u0648\u062F (${subtotal})` });
      }
      const expectedTotal = subtotal != null ? subtotal - (discount ?? 0) : itemsSum != null ? itemsSum - (discount ?? 0) : null;
      checkTotalMatches(problems, `${path}.total`, label, total, expectedTotal);
    }
  });
  (d.returns || []).forEach((r, i) => {
    const path = `returns[${i}]`;
    const label = rowName(r, i, "\u0645\u0631\u062A\u062C\u0639");
    needDate(problems, r, path, label);
    needItems(problems, r, path, label);
    for (const f of ["totalCost", "refundAmount", "cashRefundOutstanding", "cashRefundReturnedAmount"]) needNumber(problems, r, path, f, `${label}: ${fieldAr(f)}`);
    needRequiredMoney(problems, r, path, "total", `${label}: \u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A`);
    for (const f of ["total", "totalCost", "refundAmount", "cashRefundOutstanding", "cashRefundReturnedAmount"]) needNonNegative(problems, r, path, f, `${label}: ${fieldAr(f)}`);
    {
      const refund = numOrNull(r?.refundAmount);
      const returned = numOrNull(r?.cashRefundReturnedAmount);
      const outstanding = numOrNull(r?.cashRefundOutstanding);
      if (refund != null && returned != null && outstanding != null && returned + outstanding > refund + 0.01) {
        problems.push({
          path: `${path}.cashRefundReturnedAmount`,
          message: `${label}: \u0627\u0644\u0645\u0631\u062F\u0648\u062F (${returned}) + \u0627\u0644\u0645\u0633\u062A\u062D\u0642 (${outstanding}) \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0643\u0627\u0634 \u0627\u0644\u0645\u0633\u062A\u0631\u062F (${refund})`
        });
      }
      if (r?.cashRefundReviewNeeded != null && typeof r.cashRefundReviewNeeded !== "boolean") {
        problems.push({ path: `${path}.cashRefundReviewNeeded`, message: `${label}: \u0639\u0644\u0645 \u0645\u0631\u0627\u062C\u0639\u0629 \u0627\u0644\u0643\u0627\u0634 \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0635\u062D/\u063A\u0644\u0637` });
      }
    }
    itemsOf(r).forEach((it, j) => {
      const ip = `${path}.items[${j}]`;
      const il = `${label}\u060C \u0628\u0646\u062F ${j + 1}`;
      needRequiredNonNegative(problems, it, ip, "quantity", `${il}: \u0627\u0644\u0643\u0645\u064A\u0629`);
      needRequiredNonNegative(problems, it, ip, "unitPrice", `${il}: \u0627\u0644\u0633\u0639\u0631`);
      needNumber(problems, it, ip, "total", `${il}: \u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A`);
      needNonNegative(problems, it, ip, "total", `${il}: \u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A`);
      if (productOrphan(it?.productId)) {
        problems.push({ path: `${ip}.productId`, message: `${il}: \u0627\u0644\u0635\u0646\u0641 \xAB${it.productId}\xBB \u0645\u0634 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0623\u0635\u0646\u0627\u0641` });
      }
    });
    {
      const items = Array.isArray(r?.items) ? r.items : [];
      const lineValues = items.map((it) => {
        const t = numOrNull(it?.total);
        if (t != null) return t;
        const q = numOrNull(it?.quantity);
        const p = numOrNull(it?.unitPrice);
        return q != null && p != null ? q * p : null;
      });
      const itemsSum = items.length && lineValues.every((v) => v != null) ? lineValues.reduce((s, v) => s + v, 0) : null;
      checkTotalMatches(problems, `${path}.total`, label, numOrNull(r?.total), itemsSum);
    }
  });
  (d.collections || []).forEach((c, i) => {
    const path = `collections[${i}]`;
    needDate(problems, c, path, rowName(c, i, "\u062A\u062D\u0635\u064A\u0644"));
    needRequiredMoney(problems, c, path, "amount", `${rowName(c, i, "\u062A\u062D\u0635\u064A\u0644")}: \u0627\u0644\u0645\u0628\u0644\u063A`);
    needNonNegative(problems, c, path, "amount", `${rowName(c, i, "\u062A\u062D\u0635\u064A\u0644")}: \u0627\u0644\u0645\u0628\u0644\u063A`);
  });
  (d.customerSettlements || []).forEach((s, i) => {
    const path = `customerSettlements[${i}]`;
    needDate(problems, s, path, rowName(s, i, "\u062A\u0633\u0648\u064A\u0629 \u0639\u0645\u064A\u0644"));
    needRequiredMoney(problems, s, path, "amount", `${rowName(s, i, "\u062A\u0633\u0648\u064A\u0629 \u0639\u0645\u064A\u0644")}: \u0627\u0644\u0645\u0628\u0644\u063A`);
  });
  (d.payments || []).forEach((p, i) => {
    const path = `payments[${i}]`;
    const label = rowName(p, i, "\u062F\u0641\u0639\u0629");
    needRequiredMoney(problems, p, path, "amount", `${label}: \u0627\u0644\u0645\u0628\u0644\u063A`);
    needNonNegative(problems, p, path, "amount", `${label}: \u0627\u0644\u0645\u0628\u0644\u063A`);
    if (repOrphan(p?.representativeId)) {
      problems.push({ path: `${path}.representativeId`, message: `${label}: \u0627\u0644\u0645\u0646\u062F\u0648\u0628 \xAB${p.representativeId}\xBB \u0645\u0634 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0645\u0646\u062F\u0648\u0628\u064A\u0646` });
    }
    const receiptRef = p?.stockReceiptId ?? p?.receiptId;
    if (receiptRef && !receiptIds.has(String(receiptRef))) {
      problems.push({ path: `${path}.stockReceiptId`, message: `${label}: \u0627\u0644\u0627\u0633\u062A\u0644\u0627\u0645 \xAB${receiptRef}\xBB \u0645\u0634 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0627\u0633\u062A\u0644\u0627\u0645\u0627\u062A` });
    }
  });
  (d.expenses || []).forEach((e, i) => {
    const path = `expenses[${i}]`;
    const label = rowName(e, i, "\u0645\u0635\u0631\u0648\u0641");
    needDate(problems, e, path, label);
    needRequiredMoney(problems, e, path, "amount", `${label}: \u0627\u0644\u0645\u0628\u0644\u063A`);
    if (e && isNumericLike(e.amount) && Number(e.amount) <= 0) {
      problems.push({ path: `${path}.amount`, message: `${label}: \u0627\u0644\u0645\u0628\u0644\u063A \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631` });
    }
    if (!String(e?.category ?? "").trim()) {
      problems.push({ path: `${path}.category`, message: `${label}: \u0627\u0644\u062A\u0635\u0646\u064A\u0641 \u0641\u0627\u0631\u063A` });
    }
  });
  const MOVEMENT_TYPES = /* @__PURE__ */ new Set(["in", "out", "return_in", "return_out", "adjust", "opening", "opening_adjust"]);
  (d.stockMovements || []).forEach((m, i) => {
    const path = `stockMovements[${i}]`;
    const label = rowName(m, i, "\u062D\u0631\u0643\u0629 \u0645\u062E\u0632\u0648\u0646");
    if (productOrphan(m?.productId)) {
      problems.push({ path: `${path}.productId`, message: `${label}: \u0627\u0644\u0635\u0646\u0641 \xAB${m.productId}\xBB \u0645\u0634 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0623\u0635\u0646\u0627\u0641` });
    }
    needRequiredNonNegative(problems, m, path, "quantity", `${label}: \u0627\u0644\u0643\u0645\u064A\u0629`);
    if (!MOVEMENT_TYPES.has(String(m?.type ?? ""))) {
      problems.push({ path: `${path}.type`, message: `${label}: \u0646\u0648\u0639 \u0627\u0644\u062D\u0631\u0643\u0629 \xAB${String(m?.type ?? "")}\xBB \u0645\u0634 \u0645\u0639\u0631\u0648\u0641` });
    }
    needDate(problems, m, path, label);
  });
  (d.stockReceipts || []).forEach((s, i) => {
    const path = `stockReceipts[${i}]`;
    const label = rowName(s, i, "\u0627\u0633\u062A\u0644\u0627\u0645");
    needDate(problems, s, path, label);
    needItems(problems, s, path, label);
    if (repOrphan(s?.representativeId)) {
      problems.push({ path: `${path}.representativeId`, message: `${label}: \u0627\u0644\u0645\u0646\u062F\u0648\u0628 \xAB${s.representativeId}\xBB \u0645\u0634 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0645\u0646\u062F\u0648\u0628\u064A\u0646` });
    }
    for (const f of ["totalValue", "paidAmount", "costUnknownQty", "overpaidGap"]) needNumber(problems, s, path, f, `${label}: ${fieldAr(f)}`);
    for (const f of ["totalValue", "paidAmount", "costUnknownQty", "overpaidGap"]) needNonNegative(problems, s, path, f, `${label}: ${fieldAr(f)}`);
    itemsOf(s).forEach((it, j) => {
      const pid = it?.productId;
      if (productOrphan(pid)) {
        problems.push({ path: `${path}.items[${j}].productId`, message: `${label}\u060C \u0628\u0646\u062F ${j + 1}: \u0627\u0644\u0635\u0646\u0641 \xAB${pid}\xBB \u0645\u0634 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0623\u0635\u0646\u0627\u0641` });
      }
    });
    itemsOf(s).forEach((it, j) => {
      const ip = `${path}.items[${j}]`;
      const il = `${label}\u060C \u0628\u0646\u062F ${j + 1}`;
      needRequiredNonNegative(problems, it, ip, "quantity", `${il}: \u0627\u0644\u0643\u0645\u064A\u0629`);
      needRequiredNonNegative(problems, it, ip, "unitCost", `${il}: \u0633\u0639\u0631 \u0627\u0644\u0634\u0631\u0627\u0621`, { allowNull: true });
    });
    {
      const items = Array.isArray(s?.items) ? s.items : [];
      const lineValues = items.map((it) => {
        const q = numOrNull(it?.quantity);
        if (q == null) return null;
        return q * (numOrNull(it?.unitCost) ?? 0);
      });
      const itemsSum = items.length && lineValues.every((v) => v != null) ? lineValues.reduce((sum, v) => sum + v, 0) : null;
      checkTotalMatches(problems, `${path}.totalValue`, label, numOrNull(s?.totalValue), itemsSum);
    }
  });
  (d.representativeReturns || []).forEach((r, i) => {
    const path = `representativeReturns[${i}]`;
    const label = rowName(r, i, "\u0645\u0631\u062A\u062C\u0639 \u0645\u0646\u062F\u0648\u0628");
    needDate(problems, r, path, label);
    needItems(problems, r, path, label);
    if (repOrphan(r?.representativeId)) {
      problems.push({ path: `${path}.representativeId`, message: `${label}: \u0627\u0644\u0645\u0646\u062F\u0648\u0628 \xAB${r.representativeId}\xBB \u0645\u0634 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0645\u0646\u062F\u0648\u0628\u064A\u0646` });
    }
    const receiptRef = r?.receiptId ?? r?.stockReceiptId;
    if (receiptRef && !receiptIds.has(String(receiptRef))) {
      problems.push({ path: `${path}.receiptId`, message: `${label}: \u0627\u0644\u0627\u0633\u062A\u0644\u0627\u0645 \xAB${receiptRef}\xBB \u0645\u0634 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0627\u0633\u062A\u0644\u0627\u0645\u0627\u062A` });
    }
    needNumber(problems, r, path, "totalValue", `${label}: \u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A`);
    needNumber(problems, r, path, "totalCost", `${label}: \u0627\u0644\u062A\u0643\u0644\u0641\u0629`);
    needNonNegative(problems, r, path, "totalValue", `${label}: \u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A`);
    needNonNegative(problems, r, path, "totalCost", `${label}: \u0627\u0644\u062A\u0643\u0644\u0641\u0629`);
    needNonNegative(problems, r, path, "costUnknownQty", `${label}: \u0643\u0645\u064A\u0629 \u0627\u0644\u062A\u0643\u0644\u0641\u0629 \u063A\u064A\u0631 \u0627\u0644\u0645\u0639\u0631\u0648\u0641\u0629`);
    itemsOf(r).forEach((it, j) => {
      const ip = `${path}.items[${j}]`;
      const il = `${label}\u060C \u0628\u0646\u062F ${j + 1}`;
      needRequiredNonNegative(problems, it, ip, "quantity", `${il}: \u0627\u0644\u0643\u0645\u064A\u0629`);
      needNonNegative(problems, it, ip, "unitPrice", `${il}: \u0627\u0644\u0633\u0639\u0631`);
      needNonNegative(problems, it, ip, "unitCost", `${il}: \u0627\u0644\u062A\u0643\u0644\u0641\u0629`);
      if (productOrphan(it?.productId)) {
        problems.push({ path: `${ip}.productId`, message: `${il}: \u0627\u0644\u0635\u0646\u0641 \xAB${it.productId}\xBB \u0645\u0634 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0623\u0635\u0646\u0627\u0641` });
      }
    });
    {
      const items = Array.isArray(r?.items) ? r.items : [];
      const lineValues = items.map((it) => {
        const q = numOrNull(it?.quantity);
        const p = numOrNull(it?.unitPrice) ?? numOrNull(it?.unitCost);
        return q != null && p != null ? q * p : null;
      });
      const itemsSum = items.length && lineValues.every((v) => v != null) ? lineValues.reduce((sum, v) => sum + v, 0) : null;
      checkTotalMatches(problems, `${path}.totalValue`, label, numOrNull(r?.totalValue), itemsSum);
    }
  });
  for (const section of [
    "customers",
    "products",
    "invoices",
    "returns",
    "collections",
    "payments",
    "stockReceipts",
    "representativeReturns",
    "stockMovements",
    "inventoryLayers",
    "auditLogs",
    "openingStockDocs",
    "expenses",
    "customerSettlements",
    "requestLedger"
  ]) {
    (d[section] || []).forEach((row, i) => {
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        problems.push({ path: `${section}[${i}]`, message: `${sectionLabelAr(section)}: \u0633\u0637\u0631 \u0631\u0642\u0645 ${i + 1} \u0641\u0627\u0636\u064A (\u0645\u0634 \u0643\u0627\u0626\u0646 \u0628\u064A\u0627\u0646\u0627\u062A)` });
      }
    });
  }
  (d.openingStockDocs || []).forEach((doc, i) => {
    const path = `openingStockDocs[${i}]`;
    const label = rowName(doc, i, "\u0628\u0636\u0627\u0639\u0629 \u0623\u0648\u0644 \u0627\u0644\u0645\u062F\u0629");
    if (doc?.lines !== void 0 && !Array.isArray(doc.lines)) {
      problems.push({ path: `${path}.lines`, message: `${label}: \u0633\u0637\u0648\u0631 \u0623\u0648\u0644 \u0627\u0644\u0645\u062F\u0629 \u0641\u064A \u0627\u0644\u0645\u0644\u0641 \u0645\u0634 \u0642\u0627\u0626\u0645\u0629 \u2014 \u0634\u0643\u0644 \u0627\u0644\u0633\u0637\u0648\u0631 \u062A\u0627\u0644\u0641\u060C \u0645\u0631\u0641\u0648\u0636` });
    } else if ((!Array.isArray(doc?.lines) || doc.lines.length === 0) && doc?.status !== "draft" && doc?.status !== "cancelled") {
      problems.push({ path: `${path}.lines`, message: `${label} \u0628\u0644\u0627 \u0633\u0637\u0648\u0631 \u2014 \u0645\u0641\u064A\u0634 \u0635\u0646\u0641 \u0648\u0627\u062D\u062F \u0641\u064A\u0647\u0627` });
    }
    if (doc?.adjustments !== void 0 && !Array.isArray(doc.adjustments)) {
      problems.push({ path: `${path}.adjustments`, message: `${label}: \u062A\u0633\u0648\u064A\u0627\u062A \u0623\u0648\u0644 \u0627\u0644\u0645\u062F\u0629 \u0641\u064A \u0627\u0644\u0645\u0644\u0641 \u0645\u0634 \u0642\u0627\u0626\u0645\u0629 \u2014 \u0634\u0643\u0644 \u0627\u0644\u062A\u0633\u0648\u064A\u0627\u062A \u062A\u0627\u0644\u0641\u060C \u0645\u0631\u0641\u0648\u0636` });
    }
    for (const f of ["approvedValue"]) needNumber(problems, doc, path, f, `${label}: ${fieldAr(f)}`);
    needNonNegative(problems, doc, path, "approvedValue", `${label}: \u0627\u0644\u0642\u064A\u0645\u0629 \u0627\u0644\u0645\u0639\u062A\u0645\u062F\u0629`);
    needNonNegative(problems, doc, path, "approvedUnknownLines", `${label}: \u0633\u0637\u0648\u0631 \u0627\u0644\u062A\u0643\u0644\u0641\u0629 \u063A\u064A\u0631 \u0627\u0644\u0645\u0639\u0631\u0648\u0641\u0629`);
    const checkOpeningLine = (it, ip, il) => {
      needRequiredMoney(problems, it, ip, "quantity", `${il}: \u0627\u0644\u0643\u0645\u064A\u0629`);
      needRequiredNonNegative(problems, it, ip, "unitCost", `${il}: \u0627\u0644\u062A\u0643\u0644\u0641\u0629`, { allowNull: true });
      if (it && it.quantity != null && isNumericLike(it.quantity) && Number(it.quantity) <= 0) {
        problems.push({ path: `${ip}.quantity`, message: `${il}: \u0627\u0644\u0643\u0645\u064A\u0629 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631` });
      }
      if (productOrphan(it?.productId)) {
        problems.push({ path: `${ip}.productId`, message: `${il}: \u0627\u0644\u0635\u0646\u0641 \xAB${it.productId}\xBB \u0645\u0634 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0623\u0635\u0646\u0627\u0641` });
      }
      if (repOrphan(it?.representativeId)) {
        problems.push({ path: `${ip}.representativeId`, message: `${il}: \u0627\u0644\u0645\u0646\u062F\u0648\u0628 \xAB${it.representativeId}\xBB \u0645\u0634 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0645\u0646\u062F\u0648\u0628\u064A\u0646` });
      }
    };
    (Array.isArray(doc?.lines) ? doc.lines : []).forEach((it, j) => {
      const blankDraftLine = doc?.status === "draft" && it && typeof it === "object" && !String(it.productId || "").trim() && !String(it.productName || "").trim() && !(Number(it.quantity) > 0) && !(Number(it.unitCost) > 0);
      if (!blankDraftLine) checkOpeningLine(it, `${path}.lines[${j}]`, `${label}\u060C \u0633\u0637\u0631 ${j + 1}`);
    });
    (Array.isArray(doc?.adjustments) ? doc.adjustments : []).forEach((adj, a) => {
      const ap = `${path}.adjustments[${a}]`;
      const al = `${label}\u060C \u062A\u0633\u0648\u064A\u0629 ${a + 1}`;
      for (const f of ["beforeValue", "afterValue", "phantomQtyTrimmed", "phantomValueTrimmed"]) {
        needNonNegative(problems, adj, ap, f, `${al}: ${f}`);
      }
      if (adj?.lines !== void 0 && !Array.isArray(adj.lines)) {
        problems.push({ path: `${ap}.lines`, message: `${al}: \u0633\u0637\u0648\u0631 \u0627\u0644\u062A\u0633\u0648\u064A\u0629 \u0641\u064A \u0627\u0644\u0645\u0644\u0641 \u0645\u0634 \u0642\u0627\u0626\u0645\u0629 \u2014 \u0645\u0631\u0641\u0648\u0636` });
      }
      if (adj?.stocktake !== void 0 && !Array.isArray(adj.stocktake)) {
        problems.push({ path: `${ap}.stocktake`, message: `${al}: \u0633\u0637\u0648\u0631 \u0627\u0644\u062C\u0631\u062F \u0641\u064A \u0627\u0644\u0645\u0644\u0641 \u0645\u0634 \u0642\u0627\u0626\u0645\u0629 \u2014 \u0645\u0631\u0641\u0648\u0636` });
      }
      (Array.isArray(adj?.lines) ? adj.lines : []).forEach((it, j) => {
        checkOpeningLine(it, `${ap}.lines[${j}]`, `${al}\u060C \u0633\u0637\u0631 ${j + 1}`);
      });
      (Array.isArray(adj?.stocktake) ? adj.stocktake : []).forEach((row, j) => {
        const rp = `${ap}.stocktake[${j}]`;
        const rl = `${al}\u060C \u062C\u0631\u062F ${j + 1}`;
        needRequiredNonNegative(problems, row, rp, "oldQty", `${rl}: \u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0642\u062F\u064A\u0645\u0629`);
        needRequiredNonNegative(problems, row, rp, "newQty", `${rl}: \u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u062C\u062F\u064A\u062F\u0629`);
        needRequiredNonNegative(problems, row, rp, "unitCost", `${rl}: \u0627\u0644\u062A\u0643\u0644\u0641\u0629`, { allowNull: true });
        if (productOrphan(row?.productId)) {
          problems.push({ path: `${rp}.productId`, message: `${rl}: \u0627\u0644\u0635\u0646\u0641 \xAB${row.productId}\xBB \u0645\u0634 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0623\u0635\u0646\u0627\u0641` });
        }
      });
    });
  });
  (d.customers || []).forEach((c, i) => {
    if (!c || typeof c !== "object") return;
    if (!String(c.name ?? "").trim()) {
      problems.push({ path: `customers[${i}].name`, message: `\u0639\u0645\u064A\u0644 \u0631\u0642\u0645 ${i + 1}: \u0628\u0644\u0627 \u0627\u0633\u0645` });
    }
    needNumber(problems, c, `customers[${i}]`, "openingBalance", `${rowName(c, i, "\u0639\u0645\u064A\u0644")}: \u0627\u0644\u0631\u0635\u064A\u062F \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A`);
    if (c.openingBalanceDate != null && c.openingBalanceDate !== "" && !normalizeDateStr(c.openingBalanceDate)) {
      problems.push({ path: `customers[${i}].openingBalanceDate`, message: `${rowName(c, i, "\u0639\u0645\u064A\u0644")}: \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0631\u0635\u064A\u062F \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A \xAB${String(c.openingBalanceDate)}\xBB \u0645\u0634 \u062A\u0627\u0631\u064A\u062E \u062D\u0642\u064A\u0642\u064A` });
    }
    if (repOrphan(c.representativeId)) {
      problems.push({ path: `customers[${i}].representativeId`, message: `${rowName(c, i, "\u0639\u0645\u064A\u0644")}: \u0627\u0644\u0645\u0646\u062F\u0648\u0628 \xAB${c.representativeId}\xBB \u0645\u0634 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0645\u0646\u062F\u0648\u0628\u064A\u0646` });
    }
  });
  if (d.settings === null || d.settings !== void 0 && (typeof d.settings !== "object" || Array.isArray(d.settings))) {
    problems.push({ path: "settings", message: "\u0627\u0644\u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0641\u064A \u0627\u0644\u0645\u0644\u0641 \u0645\u0634 \u0643\u0627\u0626\u0646 \u0628\u064A\u0627\u0646\u0627\u062A" });
  }
  if (d.license !== void 0 && (typeof d.license !== "object" || d.license === null || Array.isArray(d.license))) {
    problems.push({ path: "license", message: "\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u062A\u0631\u062E\u064A\u0635 \u0641\u064A \u0627\u0644\u0645\u0644\u0641 \u0645\u0634 \u0643\u0627\u0626\u0646 \u0628\u064A\u0627\u0646\u0627\u062A" });
  }
  if (d.deviceState !== void 0 && (typeof d.deviceState !== "object" || d.deviceState === null || Array.isArray(d.deviceState))) {
    problems.push({ path: "deviceState", message: "\u062D\u0627\u0644\u0629 \u0627\u0644\u062C\u0647\u0627\u0632 \u0641\u064A \u0627\u0644\u0645\u0644\u0641 \u0645\u0634 \u0643\u0627\u0626\u0646 \u0628\u064A\u0627\u0646\u0627\u062A" });
  }
  if (d.settings && typeof d.settings === "object" && d.settings.logo !== void 0 && d.settings.logo !== null && typeof d.settings.logo !== "string") {
    problems.push({ path: "settings.logo", message: "\u0634\u0639\u0627\u0631 \u0627\u0644\u0645\u062D\u0644 \u0641\u064A \u0627\u0644\u0645\u0644\u0641 \u0645\u0634 \u0635\u0648\u0631\u0629 \u0646\u0635\u064A\u0629 (data URL)" });
  }
  (d.representatives || []).forEach((r, i) => {
    if (!r || typeof r !== "object") return;
    if (!String(r.name ?? "").trim()) {
      problems.push({ path: `representatives[${i}].name`, message: `\u0645\u0646\u062F\u0648\u0628 \u0631\u0642\u0645 ${i + 1}: \u0628\u0644\u0627 \u0627\u0633\u0645` });
    }
    if (r.openingBalance !== void 0) {
      needNumber(problems, r, `representatives[${i}]`, "openingBalance", `${rowName(r, i, "\u0645\u0646\u062F\u0648\u0628")}: \u0627\u0644\u0631\u0635\u064A\u062F \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A`);
    }
    if (r.openingBalanceDate != null && r.openingBalanceDate !== "" && !normalizeDateStr(r.openingBalanceDate)) {
      problems.push({ path: `representatives[${i}].openingBalanceDate`, message: `${rowName(r, i, "\u0645\u0646\u062F\u0648\u0628")}: \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0631\u0635\u064A\u062F \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A \xAB${String(r.openingBalanceDate)}\xBB \u0645\u0634 \u062A\u0627\u0631\u064A\u062E \u062D\u0642\u064A\u0642\u064A` });
    }
  });
  (d.products || []).forEach((p, i) => {
    const path = `products[${i}]`;
    if (p && typeof p === "object" && !String(p.name ?? "").trim()) {
      problems.push({ path: `${path}.name`, message: `\u0635\u0646\u0641 \u0631\u0642\u0645 ${i + 1}: \u0628\u0644\u0627 \u0627\u0633\u0645` });
    }
    const label = p?.name ? `\u0635\u0646\u0641 \xAB${p.name}\xBB` : rowName(p, i, "\u0635\u0646\u0641");
    for (const f of ["purchasePrice", "salePrice", "currentStock", "minStock"]) needNumber(problems, p, path, f, `${label}: ${fieldAr(f)}`);
    for (const f of ["purchasePrice", "salePrice"]) needNonNegative(problems, p, path, f, `${label}: ${fieldAr(f)}`);
  });
  (d.inventoryLayers || []).forEach((L, i) => {
    const path = `inventoryLayers[${i}]`;
    const label = rowName(L, i, "\u0637\u0628\u0642\u0629 \u0645\u062E\u0632\u0648\u0646");
    needNumber(problems, L, path, "quantity", `${label}: \u0627\u0644\u0643\u0645\u064A\u0629`);
    needNonNegative(problems, L, path, "quantity", `${label}: \u0627\u0644\u0643\u0645\u064A\u0629`);
    needNumber(problems, L, path, "unitCost", `${label}: \u0627\u0644\u062A\u0643\u0644\u0641\u0629`);
    needNonNegative(problems, L, path, "unitCost", `${label}: \u0627\u0644\u062A\u0643\u0644\u0641\u0629`);
    if (!L?.productId || !String(L.productId).trim()) {
      const q = numOrNull(L?.quantity);
      const c = numOrNull(L?.unitCost);
      const value = q != null && c != null ? ` \u0628\u0642\u064A\u0645\u0629 ${Math.round(q * c * 100) / 100}` : "";
      problems.push({ path: `${path}.productId`, message: `${label} \u064A\u062A\u064A\u0645\u0629 \u0628\u0644\u0627 \u0635\u0646\u0641 (\u0643\u0645\u064A\u0629 ${L?.quantity ?? "\u061F"}${value}) \u2014 \u0637\u0628\u0642\u0629 \u0645\u062E\u0632\u0648\u0646 \u0628\u0644\u0627 \u0635\u0646\u0641 \u0642\u064A\u0645\u0629 \u0634\u0628\u062D\u064A\u0629\u060C \u0645\u0631\u0641\u0648\u0636\u0629` });
    } else if (productOrphan(L.productId)) {
      problems.push({ path: `${path}.productId`, message: `${label}: \u0627\u0644\u0635\u0646\u0641 \xAB${L.productId}\xBB \u0645\u0634 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0623\u0635\u0646\u0627\u0641 \u2014 \u0637\u0628\u0642\u0629 \u064A\u062A\u064A\u0645\u0629 \u0645\u0631\u0641\u0648\u0636\u0629` });
    }
    const openingIds = new Set((d.openingStockDocs || []).map((o) => String(o?.id ?? "")));
    const rid = String(L?.receiptId || "");
    const internalSource = rid === "stock-adjust" || rid === "stock-opening" || /^(inv|ret|repret|adj|opening|stock)-/.test(rid);
    if (rid && !internalSource && !receiptIds.has(rid) && !openingIds.has(rid)) {
      problems.push({ path: `${path}.receiptId`, message: `${label}: \u0645\u0635\u062F\u0631\u0647\u0627 \xAB${L.receiptId}\xBB \u0645\u0634 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0627\u0644\u0627\u0633\u062A\u0644\u0627\u0645\u0627\u062A \u0648\u0644\u0627 \u0645\u0633\u062A\u0646\u062F\u0627\u062A \u0623\u0648\u0644 \u0627\u0644\u0645\u062F\u0629` });
    }
  });
  return problems;
}
function describeImportProblems(problems) {
  if (!problems.length) return "";
  const first = problems[0];
  const rest = problems.length > 1 ? ` (\u0648\u0643\u0645\u0627\u0646 ${problems.length - 1} \u0645\u0634\u0643\u0644\u0629 \u062A\u0627\u0646\u064A\u0629 \u0641\u064A \u0646\u0641\u0633 \u0627\u0644\u0645\u0644\u0641)` : "";
  return `\u0627\u0644\u0645\u0644\u0641 \u0645\u0634 \u0635\u0627\u0644\u062D: ${first.message}${rest}`;
}
var MONEY_FIELDS = {
  invoices: ["subtotal", "discount", "total", "paid", "overpaidGap"],
  returns: ["total", "totalCost", "refundAmount", "cashRefundOutstanding", "cashRefundReturnedAmount"],
  collections: ["amount"],
  customerSettlements: ["amount"],
  payments: ["amount"],
  expenses: ["amount"],
  stockReceipts: ["totalValue", "paidAmount", "costUnknownQty", "overpaidGap"],
  representativeReturns: ["totalValue", "totalCost"],
  customers: ["openingBalance"],
  representatives: ["openingBalance"],
  products: ["purchasePrice", "salePrice", "currentStock", "minStock"],
  inventoryLayers: ["quantity", "unitCost"],
  openingStockDocs: ["approvedValue"],
  stockMovements: ["quantity"]
};
var ITEM_MONEY = {
  invoices: ["quantity", "unitPrice", "total", "costAtSale"],
  returns: ["quantity", "unitPrice", "total", "costAtSale"],
  stockReceipts: ["quantity", "unitCost"],
  representativeReturns: ["quantity", "unitCost", "unitPrice"],
  openingStockDocs: ["quantity", "unitCost"]
};
function normalizeImportAmounts(d) {
  if (!d || typeof d !== "object") return d;
  d = normalizeImportAliases(d);
  for (const [section, fields] of Object.entries(MONEY_FIELDS)) {
    const rows = d[section];
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      for (const f of fields) {
        const parsedRow = parseImportNumber(row[f]);
        if (typeof row[f] === "string" && parsedRow != null) row[f] = parsedRow;
      }
      const itemFields = ITEM_MONEY[section];
      const itemRows = section === "openingStockDocs" ? row.lines : row.items;
      if (itemFields && Array.isArray(itemRows)) {
        for (const it of itemRows) {
          if (!it || typeof it !== "object") continue;
          for (const f of itemFields) {
            const parsedItem = parseImportNumber(it[f]);
            if (typeof it[f] === "string" && parsedItem != null) it[f] = parsedItem;
          }
        }
      }
    }
  }
  return d;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  IMPORT_SECTION_LABELS_AR,
  MAX_IMPORT_FILE_BYTES,
  collectProductRefs,
  describeImportProblems,
  describeRepairedProducts,
  importAliasProblems,
  importFileTooLarge,
  importTooLargeMessage,
  importValueLabel,
  isNumericLike,
  normalizeImportAliases,
  normalizeImportAmounts,
  parseImportNumber,
  repairOrphanProducts,
  sectionLabelAr,
  validateImportData
});
