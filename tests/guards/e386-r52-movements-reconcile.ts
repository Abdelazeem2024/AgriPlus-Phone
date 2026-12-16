/**
 * E386 (r52 / AGP-085): حركات المخزون لازم تجمع على رصيد الصنف.
 *
 * المقاس على r51: صنف بدأ صفر ⇒ استلام ١٠ ⇒ فاتورة ٣ ⇒ تسوية لـ٥.
 * الرصيد الحقيقي ٥، لكن التسوية كانت بتتخزن بالقيمة المطلقة (٢) بلا اتجاه،
 * فمجموع عمود الحركة بيطلع ١٠ − ٣ + ٢ = ٩ مش ٥ — كشف الحركة كان بيكدب على
 * الرصيد ومحدش يقدر يفسّر الفرق.
 * بعد الإصلاح: كل حركة لها اتجاه، والكشف بيعرض رصيداً جارياً آخره = رصيد الصنف.
 *
 * الباب اللي بندخل منه هو نفس باب المستخدم: استلام مخزون حقيقي، فاتورة بيع
 * حقيقية، وتسوية من شاشة الأصناف — كلها عبر متجر التطبيق نفسه.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';

const mvMod: any = await import('../../src/lib/movements');
assert.strictEqual(typeof mvMod.movementSignedQuantity, 'function',
  'r51: مفيش دالة إشارة للحركة — التسويات بتتخزن بالقيمة المطلقة بلا اتجاه، فمجموع الحركات مايجمعش على الرصيد');
const { movementSignedQuantity, movementsForExport } = mvMod;

const now = '2026-12-15T00:00:00.000Z';
const product = {
  id: 'p1', name: 'يوريا', tradeName: '', activeIngredient: '', concentration: '', company: '',
  unit: 'شيكارة', purchasePrice: 100, salePrice: 150, minStock: 0, currentStock: 0,
  category: 'fertilizer', notes: '', createdAt: now, updatedAt: now
} as any;

setupDom({
  storage: {
    'agri-plus-data': JSON.stringify(makeData({
      products: [product],
      customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
      representatives: [{ id: 'rep1', name: 'مندوب', phone: '', region: '', commissionRate: 0, active: true, createdAt: now, updatedAt: now }]
    }))
  }
});
const W = () => (globalThis as any).window;
const alerts: string[] = [];
W().alert = (m: string) => { alerts.push(String(m)); };
W().confirm = () => true;

const app = await renderApp();
const ctx: any = app.ctx();
const stockOf = () => Number((savedData()?.products || []).find((p: any) => p.id === 'p1')?.currentStock) || 0;
const movesOf = () => (savedData()?.stockMovements || []).filter((m: any) => m.productId === 'p1');

// ── ١) استلام ١٠ ────────────────────────────────────────────────────────
await app.act(async () => {
  ctx.addStockReceipt({
    representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-10', notes: '',
    items: [{ productId: 'p1', productName: 'يوريا', quantity: 10, unitCost: 100 }]
  } as any);
  await new Promise(r => setTimeout(r, 40));
});
assert.strictEqual(stockOf(), 10, 'المخزون بعد الاستلام ١٠ — طلع ' + stockOf());

// ── ٢) بيع ٣ ────────────────────────────────────────────────────────────
await app.act(async () => {
  ctx.addInvoice({
    customerId: 'c1', customerName: 'عميل', date: '2026-12-11', notes: '',
    items: [{ productId: 'p1', productName: 'يوريا', quantity: 3, unitPrice: 150, total: 450 }],
    subtotal: 450, discount: 0, total: 450
  } as any);
  await new Promise(r => setTimeout(r, 40));
});
assert.strictEqual(stockOf(), 7, 'المخزون بعد البيع ٧ — طلع ' + stockOf());

// ── ٣) تسوية من ٧ لـ٥ من شاشة الأصناف ───────────────────────────────────
await app.act(async () => {
  ctx.updateProduct('p1', { currentStock: 5 } as any);
  await new Promise(r => setTimeout(r, 40));
});
assert.strictEqual(stockOf(), 5, 'المخزون بعد التسوية ٥ — طلع ' + stockOf());

// ── القياس: مجموع الحركات = الرصيد ─────────────────────────────────────
const moves = movesOf();
assert.strictEqual(moves.length, 3, 'ثلاث حركات مخزون (استلام، بيع، تسوية) — طلع ' + moves.length);
const adjust = moves.find((m: any) => m.type === 'adjust');
assert.ok(adjust, 'فيه حركة تسوية مخزون مسجّلة');
assert.strictEqual(Number(adjust.quantity), 2, 'كمية التسوية ٢ — طلع ' + adjust.quantity);
assert.strictEqual(adjust.direction, 'out',
  'اتجاه التسوية «out» لأن الرصيد نقص — طلع ' + JSON.stringify(adjust.direction));

const signedSum = moves.reduce((sum: number, m: any) => {
  const s = movementSignedQuantity(m);
  assert.notStrictEqual(s, null, 'كل حركة اتجاهها معروف: ' + JSON.stringify(m.type) + ' / ' + JSON.stringify(m.notes));
  return sum + Number(s);
}, 0);
assert.strictEqual(Math.round(signedSum * 100) / 100, stockOf(),
  `مجموع الحركات لازم يساوي رصيد الصنف ${stockOf()} — طلع ${signedSum}`);

// ── الكشف اللي بيتطبع: آخر رصيد جارٍ = الرصيد، ومكتوب في العنوان ──────
const exp: any = movementsForExport(moves);
const lastRow = exp.rows[0]; // الأحدث أولاً
const balanceCol = Number(lastRow[4]);
assert.strictEqual(balanceCol, 5, 'عمود «الرصيد بعد الحركة» في أول سطر (الأحدث) = ٥ — طلع ' + balanceCol);
assert.ok(/الرصيد بعد آخر حركة:\s*5\b/.test(String(exp.summary)),
  'عنوان الكشف بيقول الرصيد النهائي: ' + exp.summary);
assert.ok(!/اتجاهها غير معروف/.test(String(exp.summary)),
  'مفيش حركة اتجاهها مجهول في كشف جديد: ' + exp.summary);

// ── تحكّم إيجابي: حركة قديمة بلا اتجاه بتتقرا من الملاحظة ───────────────
const legacy: any = { id: 'm9', productId: 'p1', productName: 'يوريا', type: 'adjust', quantity: 4,
  reference: 'adjust-p1', date: '2026-12-01', createdAt: now, notes: 'تسوية مخزون من شاشة الأصناف: 9 ← 5' };
assert.strictEqual(movementSignedQuantity(legacy), -4,
  'الحركة القديمة «٩ ← ٥» تتقرا −٤ من الملاحظة — طلع ' + JSON.stringify(movementSignedQuantity(legacy)));
const legacyUnknown: any = { id: 'm10', productId: 'p1', productName: 'يوريا', type: 'adjust', quantity: 4,
  reference: 'adjust-p1', date: '2026-12-01', createdAt: now, notes: '' };
assert.strictEqual(movementSignedQuantity(legacyUnknown), null,
  'حركة قديمة بلا اتجاه وبلا ملاحظة تبقى «غير معروفة» مش صفر — طلع ' + JSON.stringify(movementSignedQuantity(legacyUnknown)));
const exp2: any = movementsForExport([...moves, legacyUnknown]);
assert.ok(/1 حركة اتجاهها غير معروف/.test(String(exp2.summary)),
  'الكشف بيعدّ الحركات المجهولة الاتجاه ويقولها: ' + exp2.summary);

console.log('PASS e386: مجموع الحركات = الرصيد ٥، والتسوية اتجاهها out بكمية ٢، والعنوان بيقول الرصيد');
