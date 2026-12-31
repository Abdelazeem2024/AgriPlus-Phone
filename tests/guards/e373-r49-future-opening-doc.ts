/**
 * E373 (r49 / C-16): مستند أول المدة بتاريخ **مستقبلي** ما يتعمدش بصامت،
 * والتقييم ما يقراش طبقة بتاريخ لسه ما جاءش.
 *
 * المقاس على r48: مستند 2027-06-01 بسطر ٥@٥٠ ⇒ `approveOpeningDoc` رجّع
 * `ok:true` بصفر أخطاء وصفر تحذيرات، والمستند بقى approved بتاريخه المستقبلي،
 * وصفر تنبيه على الشاشة ⇒ مخزون وتكلفة مش موجودين النهارده بتظهر في التقارير.
 *
 * القرار التنفيذي (r49): **تحذير صريح + تأكيد + وسم على المستند**، والتقييم
 * بيستبعد الطبقات المستقبلية ويسمّي عددها.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { valueLayers } from '../../src/lib/stockValue';

const now = '2026-12-14T00:00:00.000Z';
// نسبي دائماً (الثابت كان يقلب أحمر بعد 2027-06-01)
const isoDay = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toISOString().slice(0, 10); };
const FUTURE = isoDay(180);
const TODAY = isoDay(0);

async function boot(confirmAnswer: boolean) {
  const seeded = makeData({
    customers: [], representatives: [],
    products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 50, salePrice: 80, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
  });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
  const storage: any = await import('../../src/db/storage');
  storage.restoreMemoryCache?.(null);
  const app = await renderApp();
  const store = app.ctx() as any;
  let confirmed = confirmAnswer;
  // الـharness بيحط window.confirm = () => true جوّه setupDom، فالتجاوز لازم بعده
  (globalThis as any).window.confirm = () => confirmed;
  (globalThis as any).confirm = () => confirmed;
  (globalThis as any).alert = () => {};
  return { store, app, setConfirm: (v: boolean) => { confirmed = v; (globalThis as any).window.confirm = () => confirmed; } };
}

// ── ١) تأكيد «لأ» ⇒ الاعتماد ما يحصلش ─────────────────────────────────
{
  const { store, app } = await boot(false);
  await app.act(async () => {
    store.createOpeningDoc({ date: FUTURE, notes: '', entryMode: 'manual',
      lines: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 50, costKnown: true }] });
  });
  const docId = (savedData().openingStockDocs || [])[0].id;
  let res: any = null;
  await app.act(async () => { res = store.approveOpeningDoc(docId); });
  assert.strictEqual(res.ok, false, `الاعتماد اتوقف لحد ما المحل يأكّد — ${JSON.stringify(res)}`);
  assert.ok((res.warnings || []).some((w: string) => w.includes(FUTURE)),
    `والتحذير بسمّي التاريخ — ${JSON.stringify(res.warnings)}`);
  assert.strictEqual((savedData().openingStockDocs || [])[0].status, 'draft', 'والمستند فضل مسودة');
  await app.unmount();
}

// ── ٢) تأكيد «أيوه» ⇒ يتعمد وموسوم ────────────────────────────────────
{
  const { store, app } = await boot(true);
  await app.act(async () => {
    store.createOpeningDoc({ date: FUTURE, notes: '', entryMode: 'manual',
      lines: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 50, costKnown: true }] });
  });
  const docId = (savedData().openingStockDocs || [])[0].id;
  let res: any = null;
  await app.act(async () => { res = store.approveOpeningDoc(docId); });
  assert.strictEqual(res.ok, true, `بعد التأكيد الاعتماد بيمشي — ${JSON.stringify(res)}`);
  assert.ok((res.warnings || []).some((w: string) => w.includes(FUTURE)),
    `والتحذير فاضل في نتيجة الاعتماد — ${JSON.stringify(res.warnings)}`);
  const doc = (savedData().openingStockDocs || [])[0];
  assert.strictEqual(doc.status, 'approved', 'والمستند approved');
  assert.strictEqual(doc.futureDate, true, `ووسم «تاريخ مستقبلي» على المستند — طلع ${doc.futureDate}`);

  // ── ٣) التقييم ما يقراش الطبقة المستقبلية النهارده ──────────────────
  const layers = savedData().inventoryLayers || [];
  const todayVal = valueLayers(layers, TODAY);
  assert.strictEqual(todayVal.value, 0,
    `تقييم النهارده ما بيحسبش بضاعة لسه ما جتش — طلع ${todayVal.value}`);
  assert.strictEqual(todayVal.knownQty, 0, `وصفر وحدات معروفة النهارده — طلع ${todayVal.knownQty}`);
  assert.strictEqual(todayVal.futureQty, 5, `وبيسمّي ٥ وحدات بتاريخ مستقبلي — طلع ${todayVal.futureQty}`);
  const later = valueLayers(layers, isoDay(210));
  assert.strictEqual(later.value, 250, `وبعد تاريخ المستند بيتحسب (٥×٥٠ = ٢٥٠) — طلع ${later.value}`);
  assert.strictEqual(later.futureQty, 0, 'وما بقاش فيه مستقبلي');

  // ── ٤) الوسم ظاهر على الشاشة — على سطر المستند وفي رأس المستند المفتوح ──
  const { default: OpeningStock } = await import('../../src/pages/OpeningStock');
  const page = await renderApp(OpeningStock);
  const dom = (globalThis as any).document;
  const badges = dom.querySelectorAll('[data-testid="future-doc-badge"]');
  assert.ok(badges.length >= 1, 'الوسم ظاهر على مستند بتاريخ مستقبلي في الشاشة');
  assert.match(String(badges[0].textContent || ''), /تاريخ مستقبلي/, 'ونص الوسم بيقول إن التاريخ مستقبلي: ' + String(badges[0].textContent || ''));
  await page.unmount();

  await app.unmount();
}

console.log('PASS E373: مستند بتاريخ مستقبلي ⇒ تحذير + تأكيد + وسم على المستند · والتقييم ما بيقراش طبقة قبل تاريخها وبيسمّي عددها');
