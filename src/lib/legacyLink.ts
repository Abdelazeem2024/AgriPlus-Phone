/**
 * ربط الصفوف القديمة (قبل ما نضيف المعرّفات) — في مسار التحميل المشترك
 * عشان الحاسوب والموبايل يطبقوا نفس القواعد (E29، E34، E67).
 *
 * القاعدة: نطابق النص بعد التطبيع (تشذيب + دمج المسافات + توحيد الأرقام)
 * ولا نخمّن لو فيه أكثر من احتمال: الحالة الغامضة تُترك بلا ربط وتُعدّ.
 */

export interface LegacyLinkReport {
  collectionsLinked: number;
  collectionsAmbiguous: number;
  returnsLinked: number;
  returnsAmbiguous: number;
  paymentsLinked: number;
  paymentsAmbiguous: number;
}

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** نص موحَّد للمقارنة: مسافات مدموجة، أرقام إنجليزية، بلا علامات زيادة */
export function normalizeNote(value: unknown): string {
  if (value == null) return '';
  let s = String(value);
  s = s.replace(/[٠-٩]/g, d => String(AR_DIGITS.indexOf(d)))
       .replace(/[۰-۹]/g, d => String(FA_DIGITS.indexOf(d)));
  return s.replace(/\s+/g, ' ').trim();
}

/** قوالب الملاحظة اللي البرنامج القديم كان بيكتبها للتحصيل المرتبط */
const COLLECTION_TEMPLATES = ['تحصيل مع فاتورة البيع ', 'تحصيل مع فاتورة '];
const RETURN_TEMPLATES = ['مرتجع مع فاتورة البيع ', 'مرتجع مع فاتورة '];

/**
 * الربط بالقالب اللي البرنامج القديم كتبه فقط — لا أي ملاحظة فيها الرقم.
 * التحصيل الحر اللي المستخدم كتب فيه رقم الفاتورة بيده يفضل حر (E67).
 */
function isLegacyInvoiceNote(note: string, number: string, templates: string[]): boolean {
  const n = normalizeNote(number);
  if (!n) return false;
  return templates.some(t => note === normalizeNote(t + number));
}

/** حد الكلمة: حرف أو رقم (نفس شرط ظهور المعرّف كنص مستقل) */
const WORD_CHAR = /[\p{L}\p{N}]/u;

/** نص السداد القديم المرتبط باستلام مندوب */
export function legacyPaymentNote(receiptId: string): string {
  return 'سداد مع فاتورة استلام ' + String(receiptId || '').slice(0, 8);
}

function linkByNumber<T extends { invoiceId?: string; notes?: string }>(
  rows: T[], invoices: Array<{ id: string; number: string }>, templates: string[]
): { linked: number; ambiguous: number; rows: T[] } {
  // BigSim 20k (2026-12-30): المسح القديم كان لكل صف بلا معرّف يفلتر كل
  // الفواتير ويطبّع قالب+رقم لكل واحدة (1664×20009 ⇒ تطبيع البيانات
  // 112 ثانية على الهاتف). الفهرس برقم الفاتورة المطبّع مرة واحدة:
  // note === normalize(template+number) ⟺ note تبدأ بالقالب المطبّع
  // وباقيها هو الرقم المطبّع بالحرف — نفس الربط والغموض بلا تخمين.
  const prefixes = templates.map(t => normalizeNote(t) + ' ');
  // المرشحون أولًا (2026-12-30): الصف لا يمكن أن يرتبط إلا لو ملاحظته
  // تبدأ بقالب قديم. لو لا مرشح (الحالة الشائعة: الكل مرتبط أو ملاحظات
  // حرة) لا نبني فهرس 20 ألف فاتورة أصلًا في كل فتح — نفس النتيجة صفرًا.
  const candidates: Array<{ row: T; note: string; idx: number }> = [];
  rows.forEach((row, idx) => {
    if (row.invoiceId) return;
    const note = normalizeNote(row.notes);
    if (!note || !prefixes.some(p => note.startsWith(p))) return;
    candidates.push({ row, note, idx });
  });
  if (!candidates.length) return { linked: 0, ambiguous: 0, rows };
  const byNumber = new Map<string, Array<{ id: string; number: string }>>();
  for (const inv of invoices) {
    const n = normalizeNote(inv?.number);
    if (!n) continue;
    const list = byNumber.get(n);
    if (list) list.push(inv); else byNumber.set(n, [inv]);
  }
  let linked = 0, ambiguous = 0;
  // نسخ-عند-الكتابة: المدخل قد يشارك صفوفًا حية/مختومة (أرشفة) —
  // الصف المرتبط يُنسخ، والباقي بهويته، والقائمة جديدة عند أول ربط.
  let out: T[] | null = null;
  for (const { row, note, idx } of candidates) {
    const hits = new Set<{ id: string; number: string }>();
    for (const prefix of prefixes) {
      if (!note.startsWith(prefix)) continue;
      for (const inv of byNumber.get(note.slice(prefix.length)) || []) hits.add(inv);
    }
    if (hits.size === 1) {
      if (!out) out = rows.slice();
      out[idx] = { ...row, invoiceId: [...hits][0].id };
      linked++;
    } else if (hits.size > 1) ambiguous++;
  }
  return { linked, ambiguous, rows: out || rows };
}

/**
 * يربط بنسخ-عند-الكتابة (لا يعدّل صف مدخل أبدًا) ويرجّع الأعداد
 * ويبدّل قوائم الأقسام على سطح `data` الممرَّر. يُستدعى من normalizeData،
 * فالمسارين (SQLite على الحاسوب وملف الموبايل) بياخدوا نفس النتيجة.
 */
export function linkLegacyRows(data: any): LegacyLinkReport {
  const invoices = Array.isArray(data?.invoices) ? data.invoices : [];
  const receipts = Array.isArray(data?.stockReceipts) ? data.stockReceipts : [];
  const col = linkByNumber(Array.isArray(data?.collections) ? data.collections : [], invoices, COLLECTION_TEMPLATES);
  if (col.rows !== data?.collections) data.collections = col.rows;
  const ret = linkByNumber(Array.isArray(data?.returns) ? data.returns : [], invoices, RETURN_TEMPLATES);
  if (ret.rows !== data?.returns) data.returns = ret.rows;

  let paymentsLinked = 0, paymentsAmbiguous = 0;
  // آخر لفّة تربيعية (2026-12-30): كانت كل دفعة بلا معرّف تفلتر كل
  // الاستلامات (دفعات×استلامات في كل فتح). الآن: خريطة بنص السداد
  // القديم المطبّع للمطابقة الحرفية، وبحث نصي واحد (Aho-Corasick)
  // بمعرّفات الاستلام داخل الملاحظة مع نفس شرط الحدود حرفيًا —
  // نفس الربط والغموض، والزمن خطي في حجم البيانات لا حاصل ضربها.
  const payCandidates: Array<{ p: any; note: string; idx: number }> = [];
  (Array.isArray(data?.payments) ? data.payments : []).forEach((p: any, idx: number) => {
    if (p.receiptId) return;
    const note = normalizeNote(p.notes);
    if (note) payCandidates.push({ p, note, idx });
  });
  if (payCandidates.length && receipts.length) {
    const byLegacyNote = new Map<string, number[]>();
    const patterns: Array<{ idNorm: string; idx: number }> = [];
    receipts.forEach((r: any, idx: number) => {
      const legacyNote = normalizeNote(legacyPaymentNote(r?.id));
      const list = byLegacyNote.get(legacyNote);
      if (list) list.push(idx); else byLegacyNote.set(legacyNote, [idx]);
      const idNorm = r?.id ? normalizeNote(String(r.id)) : '';
      if (idNorm) patterns.push({ idNorm, idx });
    });
    // Aho-Corasick على معرّفات الاستلام المطبّعة
    interface ACNode { next: Map<string, number>; fail: number; out: number[] }
    const nodes: ACNode[] = [{ next: new Map(), fail: 0, out: [] }];
    for (const { idNorm, idx } of patterns) {
      let v = 0;
      for (let i = 0; i < idNorm.length; i++) {
        const ch = idNorm[i];
        let nxt = nodes[v].next.get(ch);
        if (nxt === undefined) {
          nxt = nodes.length;
          nodes[v].next.set(ch, nxt);
          nodes.push({ next: new Map(), fail: 0, out: [] });
        }
        v = nxt;
      }
      nodes[v].out.push(idx);
    }
    const queue: number[] = [];
    for (const v of nodes[0].next.values()) queue.push(v);
    for (let q = 0; q < queue.length; q++) {
      const v = queue[q];
      for (const [ch, u] of nodes[v].next) {
        let f = nodes[v].fail;
        while (f && !nodes[f].next.has(ch)) f = nodes[f].fail;
        nodes[u].fail = nodes[f].next.get(ch) ?? 0;
        if (nodes[nodes[u].fail].out.length) nodes[u].out.push(...nodes[nodes[u].fail].out);
        queue.push(u);
      }
    }
    const idLen = new Map<number, number>();
    for (const { idNorm, idx } of patterns) idLen.set(idx, idNorm.length);
    let payOut: any[] | null = null;
    for (const { p, note, idx } of payCandidates) {
      const hits = new Set<number>(byLegacyNote.get(note) || []);
      let v = 0;
      for (let i = 0; i < note.length; i++) {
        const ch = note[i];
        while (v && !nodes[v].next.has(ch)) v = nodes[v].fail;
        v = nodes[v].next.get(ch) ?? 0;
        for (const idx of nodes[v].out) {
          if (hits.has(idx)) continue;
          // نفس شرط حدود الكلمة حرفيًا: ما قبل المعرّف وما بعده ليسا حرفًا أو رقمًا
          const start = i - (idLen.get(idx) || 0) + 1;
          const before = start === 0 ? '' : [...note.slice(0, start)].pop() || '';
          const afterAt = i + 1;
          const after = afterAt >= note.length ? '' : [...note.slice(afterAt)][0] || '';
          if ((!before || !WORD_CHAR.test(before)) && (!after || !WORD_CHAR.test(after))) hits.add(idx);
        }
      }
      if (hits.size === 1) {
        if (!payOut) payOut = (data.payments as any[]).slice();
        payOut[idx] = { ...p, receiptId: receipts[[...hits][0]].id };
        paymentsLinked++;
      }
      else if (hits.size > 1) paymentsAmbiguous++;
    }
    if (payOut) data.payments = payOut;
  }

  return {
    collectionsLinked: col.linked, collectionsAmbiguous: col.ambiguous,
    returnsLinked: ret.linked, returnsAmbiguous: ret.ambiguous,
    paymentsLinked, paymentsAmbiguous
  };
}

/** كل التحصيلات/المرتجعات المرتبطة بفاتورة: بالمعرّف أو (للقديم) برقم الفاتورة */
export function linkedCollectionsFor(data: any, invoice: { id: string; number: string }): any[] {
  return (data?.collections || []).filter((c: any) =>
    c.invoiceId === invoice.id ||
    (!c.invoiceId && isLegacyInvoiceNote(normalizeNote(c.notes), invoice.number, COLLECTION_TEMPLATES)));
}

export function linkedReturnsFor(data: any, invoice: { id: string; number: string }): any[] {
  return (data?.returns || []).filter((r: any) =>
    r.invoiceId === invoice.id ||
    (!r.invoiceId && isLegacyInvoiceNote(normalizeNote(r.notes), invoice.number, RETURN_TEMPLATES)));
}
