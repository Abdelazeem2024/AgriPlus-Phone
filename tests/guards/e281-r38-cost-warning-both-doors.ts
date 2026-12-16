/**
 * E281 (R38 / C-15 من البابين + PC-063): نفس حكم التكلفة على **الإضافة** وعلى **التعديل**،
 * والتكلفة المجهولة بتتوسّم على السطر مش بتتحوّل لصفر.
 *
 * قياس المراجع على r37: التحذير كان مبني جوّه مسار الإضافة بس. تعديل كمية
 * فاتورة بعد الاستلام (بيع ١×١٠ وتكلفته ٦٠ ⇒ تعديل الكمية لـ٢) كان بيحفظ
 * خسارة ١٠٠ **بلا أي كلمة**.
 * قرار المالك (١٤ ديسمبر، بعد كسر r38 الأول): **مفيش** تحذير دائم على أي
 * تكلفة مجهولة — إزعاج لكل محل مش بيسجّل أسعار شراء. المطلوب إن السطر
 * يتوسّم `costUnknown` والربح يبان «غير معروف» في التقارير.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { summarizeCost } from '../../src/lib/costs';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now };
const prod = (extra: any = {}) => ({ id: 'p1', name: 'مانكوزيب', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now, ...extra });

async function boot(seedObj: any) {
  const seed = makeData(seedObj);
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  const confirms: string[] = [];
  const alerts: string[] = [];
  let answer = true;
  (globalThis as any).window.confirm = (m: string) => { confirms.push(String(m)); return answer; };
  (globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
  const app = await renderApp();
  return { app, store: app.ctx() as any, confirms, alerts, setAnswer: (v: boolean) => { answer = v; } };
}

// ── ١) باب الإضافة: تكلفة مجهولة (٣@٠) وسعر أقل من سعر الشراء المسجَّل ⇒ تحذير ──
{
  const { app, store, confirms, setAnswer } = await boot({
    customers: [cust],
    products: [prod({ currentStock: 3 })],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 3, unitCost: 0, receiptId: 'r1', date: '2026-11-01' }]
  });
  const inv = {
    customerId: 'c1', customerName: 'عميل', date: '2026-12-14',
    items: [{ productId: 'p1', productName: 'مانكوزيب', quantity: 1, unitPrice: 10, total: 10 }],
    subtotal: 10, discount: 0, total: 10, notes: ''
  };
  setAnswer(false);
  let ok: any;
  await app.act(async () => { ok = store.addInvoice(inv as any, 0); });
  assert.strictEqual(ok, false, '«إلغاء» على تحذير التكلفة مايحفظش');
  assert.ok(confirms.some(c => /أقل من التكلفة المسجَّلة/.test(c)),
    `تحذير التكلفة المجهولة تحت سعر الشراء ظهر من باب الإضافة — ${confirms.join(' | ').slice(0, 200)}`);
  assert.strictEqual((savedData().invoices || []).length, 0, 'ومافيش فاتورة اتسجلت');

  setAnswer(true);
  await app.act(async () => { ok = store.addInvoice(inv as any, 0); });
  assert.strictEqual(ok, true, '«متابعة» بتحفظ');
  const savedItem = savedData().invoices[0].items[0];
  assert.strictEqual(savedItem.costAtSale, null, 'والتكلفة مسجَّلة «غير معروفة» (null) مش صفر');
  assert.strictEqual(savedItem.costUnknown, true, `والسطر متوسّم costUnknown — ${JSON.stringify(savedItem)}`);
  const sum = summarizeCost([savedItem], savedData().products);
  assert.ok(sum.unknownItems > 0 && sum.cost === 0, `وتقرير الربح بيعدّه مجهول مش صفر — ${JSON.stringify(sum)}`);
  await app.unmount();
}

// ── ٢) باب التعديل: خسارة بعد تعديل الكمية ⇒ تحذير بالمبلغ، و«إلغاء» مايغيّرش الفاتورة ──
{
  const { app, store, confirms, setAnswer } = await boot({
    customers: [cust],
    products: [prod({ currentStock: 10 })],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 10, unitCost: 60, receiptId: 'r1', date: '2026-11-01' }]
  });
  setAnswer(true);
  let ok: any;
  await app.act(async () => {
    ok = store.addInvoice({
      customerId: 'c1', customerName: 'عميل', date: '2026-12-13',
      items: [{ productId: 'p1', productName: 'مانكوزيب', quantity: 1, unitPrice: 10, total: 10 }],
      subtotal: 10, discount: 0, total: 10, notes: ''
    } as any, 0);
  });
  assert.strictEqual(ok, true, 'الفاتورة الخاسرة اتسجلت بعد «متابعة»');
  const id = savedData().invoices[0].id;

  confirms.length = 0;
  setAnswer(false);
  await app.act(async () => {
    ok = store.updateInvoice(id, {
      items: [{ productId: 'p1', productName: 'مانكوزيب', quantity: 2, unitPrice: 10, total: 20 }],
      subtotal: 20, discount: 0, total: 20
    });
  });
  assert.strictEqual(ok, false, '«إلغاء» على تحذير الخسارة في التعديل مايحفظش التعديل');
  assert.ok(confirms.some(c => /أقل من التكلفة/.test(c)),
    `تحذير الخسارة ظهر من باب التعديل — ${confirms.join(' | ').slice(0, 200)}`);
  assert.ok(confirms.some(c => /بتضيع 100/.test(c)),
    `وبيقول المبلغ المهدور (٢ × (٦٠−١٠) = ١٠٠) — ${confirms.join(' | ').slice(0, 240)}`);
  const unchanged = savedData().invoices[0];
  assert.strictEqual(Number(unchanged.items[0].quantity), 1, 'والفاتورة زي ما هي (الكمية ١)');
  assert.strictEqual(Number(unchanged.total), 10, 'والإجمالي ١٠');

  confirms.length = 0;
  setAnswer(true);
  await app.act(async () => {
    ok = store.updateInvoice(id, {
      items: [{ productId: 'p1', productName: 'مانكوزيب', quantity: 2, unitPrice: 10, total: 20 }],
      subtotal: 20, discount: 0, total: 20
    });
  });
  assert.strictEqual(ok, true, '«متابعة» بتنفّذ التعديل');
  assert.strictEqual(Number(savedData().invoices[0].items[0].quantity), 2, 'والكمية بقت ٢');
  await app.unmount();
}

// ── ٣) تكلفة مجهولة **فوق** سعر الشراء: مفيش تحذير (قرار المالك) لكن السطر متوسّم ──
{
  const { app, store, confirms } = await boot({
    customers: [cust],
    products: [prod({ currentStock: 1 })],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 1, unitCost: 40, receiptId: 'r1', date: '2026-11-01' }]
  });
  let ok: any;
  await app.act(async () => {
    ok = store.addInvoice({
      customerId: 'c1', customerName: 'عميل', date: '2026-12-13',
      items: [{ productId: 'p1', productName: 'مانكوزيب', quantity: 1, unitPrice: 100, total: 100 }],
      subtotal: 100, discount: 0, total: 100, notes: ''
    } as any, 0);
  });
  assert.strictEqual(ok, true, 'بيع ١٠٠ بتكلفة ٤٠ بيتحفظ');
  const id = savedData().invoices[0].id;
  confirms.length = 0;
  await app.act(async () => {
    ok = store.updateInvoice(id, {
      items: [{ productId: 'p1', productName: 'مانكوزيب', quantity: 2, unitPrice: 100, total: 200 }],
      subtotal: 200, discount: 0, total: 200
    });
  });
  assert.strictEqual(ok, true, 'تعديل الكمية لـ٢ (الوحدة التانية بلا طبقة) بيتحفظ');
  assert.ok(!confirms.some(c => /تكلفة غير معروفة/.test(c)),
    `ومفيش تحذير دائم على التكلفة المجهولة (قرار المالك) — ${confirms.join(' | ').slice(0, 160)}`);
  const item = savedData().invoices[0].items[0];
  assert.strictEqual(item.costUnknown, true, `بس السطر متوسّم costUnknown — ${JSON.stringify(item)}`);
  const sum = summarizeCost([item], savedData().products);
  assert.strictEqual(sum.unknownItems, 1, `وتقرير الربح بيقول عليه مجهول — ${JSON.stringify(sum)}`);
  await app.unmount();
}
console.log('PASS E281: تحذير الخسارة شغال من باب الإضافة وباب التعديل، والتكلفة المجهولة متوسّمة costUnknown بلا تحذير دائم');
