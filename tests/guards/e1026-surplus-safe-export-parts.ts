/** E1026: بنود 3+11+12 — قاعدة اليقين أو التأكد (2026-12-30).
 * 3: بيع من فائض طبقات — رسالة التأكيد تطابق الاستهلاك الفعلي بالأرقام.
 * 11: الوضع الآمن مفروض في المتجر، والتحذير قبل السقف مرة في الجلسة،
 *     والتصدير شغال في الوضع الآمن.
 * 12: التصدير على أجزاء مطابقة حرفيًا، غلاف plain/encrypted/auto
 *     يفك ويرجع، وكتابة الملف بالأجزاء بالترتيب. */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData, STORAGE_KEY } from './lib/harness';
let n = 0; const ok = (v: any, l: string) => { n++; assert.ok(v, l); };
const eq = (a: any, b: any, l: string) => { n++; assert.strictEqual(a, b, `${l}: ${a} !== ${b}`); };
const now = '2026-12-30T00:00:00.000Z';

// ── 3أ: حساب النقص نفسه بالأرقام ──
const sv: any = await import('../../src/lib/stockValue');
const prod = (stock: number) => [{ id: 'p1', name: 'كالسيوم', currentStock: stock }];
const layer = (q: number, c: number, extra: any = {}) =>
  ({ id: 'l' + q + '-' + c, productId: 'p1', quantity: q, unitCost: c, date: '2026-01-01', ...extra });
{
  const s = sv.stockShortages([{ productId: 'p1', quantity: 1 }], prod(0), [layer(10, 60)], '2026-12-30')[0];
  eq(s.surplusLayerQty, 10, 'surplus 10');
  eq(s.knownCoverQty, 1, 'known cover 1');
  eq(s.knownCoverCost, 60, 'known cost 60');
  eq(s.unknownCoverQty, 0, 'unknown cover 0');
  eq(s.resultingStock, -1, 'resulting -1');
  const w = sv.stockShortageWarning([s]);
  ok(w.includes('فائض 10') && w.includes('تكلفة معروفة 60') && w.includes('الرصيد بعد البيع -1'),
    'warning truthful numbers: ' + w);
  ok(!w.includes('تكلفتها غير معروفة'), 'warning must not claim unknown: ' + w);
  // جزئي: رصيد 0 طبقات 10×60 بيع 12 ⇒ معروف 10 (600) ومجهول 2
  const s2 = sv.stockShortages([{ productId: 'p1', quantity: 12 }], prod(0), [layer(10, 60)], '2026-12-30')[0];
  eq(s2.knownCoverQty, 10, 'partial known 10'); eq(s2.knownCoverCost, 600, 'partial cost 600');
  eq(s2.unknownCoverQty, 2, 'partial unknown 2');
  const w2 = sv.stockShortageWarning([s2]);
  ok(w2.includes('2 وحدة تكلفتها غير معروفة'), 'partial warning names unknown 2: ' + w2);
  // طبقة فائض مجهولة: المجهول حقيقي ويتسمى
  const s3 = sv.stockShortages([{ productId: 'p1', quantity: 1 }], prod(0),
    [layer(10, 0, { costUnknown: true })], '2026-12-30')[0];
  eq(s3.knownCoverQty, 0, 'unknown layer known 0'); eq(s3.unknownCoverQty, 1, 'unknown layer unknown 1');
  ok(sv.stockShortageWarning([s3]).includes('1 وحدة تكلفتها غير معروفة'), 'unknown layer warning');
  // بلا طبقات خالص: زي زمان
  const s4 = sv.stockShortages([{ productId: 'p1', quantity: 3 }], prod(1), [], '2026-12-30')[0];
  eq(s4.unknownCoverQty, 3, 'no layers unknown 3'); eq(s4.surplusLayerQty, 0, 'no layers surplus 0');
}

// ── 12أ: أجزاء JSON مطابقة حرفيًا ──
const jp: any = await import('../../src/lib/jsonParts');
{
  const cases: any[] = [
    { a: 1, b: [1, 'نص "مقتبس" \\ \n', null, true, 1e21, -0, NaN, Infinity], c: { d: undefined, e: [undefined] } },
    { big: 'x'.repeat(600000), emoji: '😀'.repeat(200000), arr: Array.from({ length: 5000 }, (_, i) => ({ i, s: 'صنف' + i })) },
    [1, [2, [3, { z: 'آخر' }]]], 'نص', 42, null, { when: new Date('2026-12-30T00:00:00.000Z') }
  ];
  for (const c of cases) {
    const parts = jp.stringifyJsonParts(c);
    eq(parts.join(''), JSON.stringify(c), 'parts identical to JSON.stringify');
    ok(Math.max(...parts.map((p: string) => p.length)) <= jp.JSON_PART_MAX_CHARS, 'part size bounded');
    // كل جزء يترمز UTF-8 لوحده = نفس بايتات الكل (لا زوج بديل مقطوع)
    const enc = new TextEncoder();
    const joined = Buffer.concat(parts.map((p: string) => Buffer.from(enc.encode(p))));
    ok(joined.equals(Buffer.from(enc.encode(JSON.stringify(c)))), 'utf8 bytes identical');
  }
}

// ── 3ب+12ب: متجر فعلي — بيع فائض، إغلاق/فتح، تصدير/استيراد ──
const shop = makeData({
  customers: [{ id: 'c1', name: 'عميل', openingBalance: 0, createdAt: now }],
  products: [{ id: 'p1', name: 'كالسيوم', unit: 'عبوة', purchasePrice: 60, salePrice: 100, currentStock: 0, createdAt: now }],
  openingStockDocs: [{ id: 'o1', status: 'approved', date: '2026-01-01', approvedValue: 600,
    lines: [{ productId: 'p1', quantity: 10, unitCost: 60, layerId: 'l1' }] }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 10, unitCost: 60, receiptId: 'o1', date: '2026-01-01' }],
  auditLogs: []
});
setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(shop) } });
const alerts: string[] = []; const confirms: string[] = [];
(globalThis as any).window.alert = (m: string) => alerts.push(String(m));
(globalThis as any).window.confirm = (m: string) => { confirms.push(String(m)); return true; };
const app = await renderApp();
const ctx: any = app.ctx();
let sold: any;
await app.act(async () => {
  sold = ctx.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-30',
    items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, discount: 0, total: 100 }, 100, { requestId: 'e1026-surplus' });
});
eq(sold, true, 'surplus sale saved');
ok(confirms.some(c => c.includes('فائض 10') && c.includes('تكلفة معروفة 60') && c.includes('الرصيد بعد البيع -1')),
  'store confirm truthful: ' + JSON.stringify(confirms));
ok(!confirms.some(c => c.includes('تكلفتها غير معروفة')), 'no false unknown claim');
let saved: any = savedData();
eq(saved.products[0].currentStock, -1, 'stock -1 after sale');
eq(saved.inventoryLayers.reduce((a: number, l: any) => a + l.quantity, 0), 9, 'layers 9 left');
eq(saved.invoices[0].items[0].costAtSale, 60, 'costAtSale 60 known');
ok(!saved.invoices[0].items[0].costUnknown, 'line not unknown');

// تصدير على أجزاء + استيراد راجع: نفس الأرقام
const st: any = await import('../../src/db/storage');
const env: any = await import('../../src/lib/backupEnvelope');
const pw: any = await import('../../src/lib/password');
{
  const plainParts = await st.exportBackupFileParts('plain-json');
  ok(Math.max(...plainParts.map((p: string) => p.length)) <= 262144, 'plain-json parts bounded');
  const parsed = JSON.parse(plainParts.join(''));
  eq(parsed.products[0].currentStock, -1, 'export carries stock -1');
  ok(parsed.integrityHash, 'export fingerprint present');
  const res = await st.importFromJSON(plainParts.join(''), { acknowledgeMissing: true, acknowledgeLocks: true });
  eq(res.success, true, 're-import plain-json: ' + res.message);
  saved = savedData();
  eq(saved.products[0].currentStock, -1, 'stock -1 after round-trip');
  eq(saved.inventoryLayers.reduce((a: number, l: any) => a + l.quantity, 0), 9, 'layers 9 after round-trip');
  eq(saved.invoices[0].items[0].costAtSale, 60, 'cost 60 after round-trip');
}
{
  // غلاف الأنماط الثلاثة من أجزاء، وفكّه يرجع نفس الحمولة
  const inner = jp.stringifyJsonParts({ hello: 'محل', rows: Array.from({ length: 3000 }, (_, i) => ({ i, v: i * 7 })) });
  const hash = await pw.hashPassword('سر-المحل-123');
  for (const [kind, opts, decodePw] of [
    ['plain', {}, undefined],
    ['encrypted', { password: 'سر-المحل-123', profitHash: hash }, 'سر-المحل-123'],
    ['auto', { profitHash: hash }, 'سر-المحل-123']
  ] as any[]) {
    const parts = await env.encodeBackupEnvelopeParts(inner, { kind, ...opts });
    ok(Math.max(...parts.map((p: string) => p.length)) <= 262144 + 16, kind + ' envelope parts bounded');
    const decoded = await env.decodeBackupEnvelope(parts.join(''), decodePw);
    eq(decoded.innerJson, inner.join(''), kind + ' envelope round-trip identical');
    eq(decoded.header.kind, kind, kind + ' header kind');
  }
  // كتابة ملف بالأجزاء بالترتيب (حدّ نظام الملفات مبدّل، المسار حقيقي)
  const share: any = await import('../../src/lib/shareIo');
  const writes: string[] = [];
  const orig = { ...share.shareIo };
  share.shareIo.writeFile = async (o: any) => { writes.push('W:' + o.data); return { uri: 'file:///x' }; };
  share.shareIo.appendFile = async (o: any) => { writes.push('A:' + o.data); return { uri: 'file:///x' }; };
  share.shareIo.deleteFile = async () => {};
  share.shareIo.share = async () => {};
  try {
    const r = await share.writeAndShareExportFile({ filename: 'نسخة.json', dataParts: ['أ', 'ب', 'ج'], encoding: 'utf8' });
    eq(r.success, true, 'parts write+share success');
    eq(writes.join('|'), 'W:أ|A:ب|A:ج', 'parts written in order write+append');
  } finally { Object.assign(share.shareIo, orig); }
}
await app.unmount();

// ── 11: وضع آمن في المتجر + تحذير قبل السقف + تصدير شغال ──
async function ceilingShop(settlements: number) {
  const big = makeData({
    customers: [{ id: 'c1', name: 'عميل', openingBalance: 0, createdAt: now }],
    products: [{ id: 'p1', name: 'كالسيوم', unit: 'عبوة', purchasePrice: 60, salePrice: 100, currentStock: 100, createdAt: now }],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 100, unitCost: 60, date: '2026-01-01' }],
    customerSettlements: Array.from({ length: settlements }, () => ({})),
    auditLogs: []
  });
  setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(big) } });
  // ذاكرة الوحدة شايلة محل القسم اللي قبله — زرع متعمد عبر مسار الحفظ
  eq(st.saveData(big, { allowEmpty: true, allowStaleWrite: true }), true, 'seed ceiling shop');
  alerts.length = 0; confirms.length = 0;
  (globalThis as any).window.alert = (m: string) => alerts.push(String(m));
  (globalThis as any).window.confirm = (m: string) => { confirms.push(String(m)); return true; };
  return renderApp();
}
const invInput = (rid: string) => [{ customerId: 'c1', customerName: 'عميل', date: '2026-12-30',
  items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 1, unitPrice: 100, total: 100 }],
  subtotal: 100, discount: 0, total: 100 }, 0, { requestId: rid }];
{
  // 620 ألف تسوية × 220 ≈ 136MB تقديرية > سقف 128MB = وضع آمن
  const app2 = await ceilingShop(620000);
  eq(st.getDataCeilingState(app2.ctx().data).level, 'safe', 'ceiling safe');
  let r: any;
  await app2.act(async () => { r = app2.ctx().addInvoice(...invInput('e1026-safe')); });
  eq(r, false, 'new invoice blocked in safe mode');
  ok(alerts.some(a => a.includes('وضع آمن') && a.includes('أرشفة')), 'safe message names archiving: ' + JSON.stringify(alerts));
  eq(confirms.length, 0, 'no shortage/cost confirm before safe block');
  eq(savedData().invoices.length, 0, 'nothing saved in safe mode');
  const parts = await st.exportBackupFileParts('plain');
  ok(parts.join('').startsWith('{"format":"agri-plus-backup"'), 'export works in safe mode');
  await app2.unmount();
}
{
  // 230 ألف × 220 ≈ 50MB = تحذير: تأكيد مرة واحدة في الجلسة ثم بيع
  const app3 = await ceilingShop(230000);
  eq(st.getDataCeilingState(app3.ctx().data).level, 'warn', 'ceiling warn');
  let r1: any, r2: any;
  await app3.act(async () => { r1 = app3.ctx().addInvoice(...invInput('e1026-warn1')); });
  await app3.act(async () => { r2 = app3.ctx().addInvoice(...invInput('e1026-warn2')); });
  eq(r1, true, 'warn invoice 1 saved'); eq(r2, true, 'warn invoice 2 saved');
  eq(confirms.filter(c => c.includes('تنبيه حجم')).length, 1, 'warn confirm once per session');
  eq(savedData().invoices.length, 2, 'both warn invoices saved');
  await app3.unmount();
}

console.log(`e1026-surplus-safe-export-parts: ${n} checks PASS`);
