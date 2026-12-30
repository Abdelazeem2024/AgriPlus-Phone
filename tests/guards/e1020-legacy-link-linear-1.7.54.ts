/**
 * E1020 (2026-12-30): آخر لفّة تربيعية في ربط الصفوف القديمة — كل دفعة
 * مندوب بلا معرّف كانت تفلتر كل الاستلامات في كل فتح (دفعات×استلامات)،
 * وفهرس الفواتير كان يُبنى حتى لو لا صف مرشحًا. الإصلاح: مرشحون أولًا،
 * خريطة بنص السداد القديم، وبحث نصي واحد بمعرّفات الاستلام.
 * الحارس يقارن النتيجة بالخوارزمية القديمة حرفيًا (مرجع غبي) على حالات
 * عشوائية، ويقيس الحجم الكبير.
 */
import assert from 'node:assert';
import { linkLegacyRows, normalizeNote, legacyPaymentNote } from '../../src/lib/legacyLink';

const WORD = /[\p{L}\p{N}]/u;
function noteHas(note: string, n: string): boolean {
  if (!n) return false;
  let from = 0;
  for (;;) {
    const at = note.indexOf(n, from);
    if (at < 0) return false;
    const before = at === 0 ? '' : [...note.slice(0, at)].pop() || '';
    const afterAt = at + n.length;
    const after = afterAt >= note.length ? '' : [...note.slice(afterAt)][0] || '';
    if ((!before || !WORD.test(before)) && (!after || !WORD.test(after))) return true;
    from = at + 1;
  }
}
/** الخوارزمية القديمة حرفيًا: فلترة كل الاستلامات لكل دفعة */
function brutePayments(data: any) {
  let linked = 0, ambiguous = 0;
  for (const p of data.payments) {
    if (p.receiptId) continue;
    const note = normalizeNote(p.notes);
    if (!note) continue;
    const hits = data.stockReceipts.filter((r: any) =>
      normalizeNote(legacyPaymentNote(r.id)) === note ||
      (r.id && noteHas(note, normalizeNote(String(r.id)))));
    if (hits.length === 1) { p.receiptId = hits[0].id; linked++; }
    else if (hits.length > 1) ambiguous++;
  }
  return { linked, ambiguous };
}

let seed = 42;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = (a: any[]) => a[Math.floor(rnd() * a.length)];

for (let round = 0; round < 60; round++) {
  const receipts = Array.from({ length: 30 }, (_, i) => ({
    id: pick(['rcp-', 'استلام-', 'x', '']) + pick([i, i % 7, '١٢٣', 'ab']) + pick(['', '-9', 'zz'])
  }));
  const payments = Array.from({ length: 40 }, (_, i) => {
    const r = pick(receipts);
    return {
      id: 'p' + i,
      ...(rnd() < 0.15 ? { receiptId: 'keep-me' } : {}),
      notes: pick([
        'دفعة للمندوب', '', legacyPaymentNote(r.id),
        'سداد ' + r.id + ' كامل', 'سداد x' + r.id, r.id + '9',
        '(' + r.id + ')', 'دفعة ' + r.id + ' و ' + pick(receipts).id
      ])
    };
  });
  const a: any = { invoices: [], collections: [], returns: [], stockReceipts: structuredClone(receipts), payments: structuredClone(payments) };
  const b: any = structuredClone(a);
  const rep = linkLegacyRows(a);
  const brute = brutePayments(b);
  assert.deepEqual(a.payments.map((p: any) => p.receiptId || null), b.payments.map((p: any) => p.receiptId || null), `جولة ${round}: نفس الربط`);
  assert.equal(rep.paymentsLinked, brute.linked, `جولة ${round}: عدد المرتبط`);
  assert.equal(rep.paymentsAmbiguous, brute.ambiguous, `جولة ${round}: عدد الغامض`);
}

// الحجم الكبير: 20,009 فاتورة + 1,664 تحصيلًا قديمًا + 5,000 استلام ودفعة بلا معرّف
const big: any = {
  invoices: Array.from({ length: 20009 }, (_, i) => ({ id: 'inv-' + i, number: 'INV-' + i })),
  collections: Array.from({ length: 1664 }, (_, i) => ({ id: 'col-' + i, notes: 'تحصيل مع فاتورة INV-' + i })),
  returns: [],
  stockReceipts: Array.from({ length: 5000 }, (_, i) => ({ id: 'rcp-' + String(i).padStart(8, '0') })),
  payments: Array.from({ length: 5000 }, (_, i) => ({ id: 'pay-' + i, notes: 'دفعة للمندوب' }))
};
const t0 = performance.now();
const bigRep = linkLegacyRows(big);
const ms = performance.now() - t0;
assert.equal(bigRep.collectionsLinked, 1664, 'كل التحصيلات القديمة ارتبطت');
assert.equal(bigRep.paymentsLinked, 0);
assert.ok(ms < 2000, `الربط لازم يبقى خطيًا — أخد ${Math.round(ms)}ms`);

// فتح متكرر بلا مرشحين (الكل مرتبط/ملاحظات حرة): لا بناء فهرس أصلًا
const open: any = {
  invoices: big.invoices,
  collections: Array.from({ length: 1664 }, (_, i) => ({ id: 'c' + i, notes: 'تحصيل' })),
  returns: [], stockReceipts: big.stockReceipts,
  payments: Array.from({ length: 5000 }, (_, i) => ({ id: 'p' + i, notes: 'دفعة للمندوب' }))
};
const t1 = performance.now();
linkLegacyRows(open);
const openMs = performance.now() - t1;
assert.ok(openMs < 2000, `فتح بلا مرشحين لازم يبقى سريعًا — أخد ${Math.round(openMs)}ms`);
console.log(`PASS E1020: ربط خطي مطابق للقديم (60 جولة عشوائية) · حجم كبير ${Math.round(ms)}ms · فتح بلا مرشحين ${Math.round(openMs)}ms`);
