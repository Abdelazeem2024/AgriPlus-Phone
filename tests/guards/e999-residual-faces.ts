/**
 * E999 (وجوه متبقية من تحقق البنود، 1.7.44):
 *  ١) M-037: قسم مش قائمة في مرآة localStorage كان بيتحوّل [] قبل
 *     `normalizeData` فيعدّي على الحجر/الإنقاذ — دلوقتي الخام بيروح
 *     للحجر نفسه: نسخة إنقاذ + تحذير + وقف كتابة تلقائية لحد إقرار.
 *  ٢) M-049: أرشيف التدقيق نفسه كان بلا سقف في localStorage — دلوقتي
 *     محدوّد بأحدث AUDIT_ARCHIVE_CAP، والقص بعدّاد صريح يسافر في
 *     deviceState، وإعادة الاستيراد ما تضخّمش العدّاد ولا تحيي المقصوص.
 *  ٣) M-002: تكلفة الشراء في فواتير الشراء والأصناف كانت ظاهرة بلا
 *     بوابة — دلوقتي مقنّعة طول ما جلسة الأرباح مقفولة، والإدخال شغال.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, STORAGE_KEY } from './lib/harness';

setupDom({});
const ls = (globalThis as any).localStorage;
const storage: any = await import('../../src/db/storage');
const gate: any = await import('../../src/lib/profitGate');
const cust = (id: string, name: string) => ({
  id, name, phone: '', address: '', balance: 0, openingBalance: 0,
  createdAt: '2026-01-01', updatedAt: '2026-01-01'
});

// ── ١) M-037: قسم تالف في المرآة بيتحجر، مش بيختفي ──────────────────
{
  const raw = JSON.stringify({
    ...makeData({ customers: [cust('c1', 'أحمد')] }),
    invoices: { marker: 'CORRUPT-SECTION-MARKER' },
    schemaVersion: 2, savedAt: '2026-12-01T00:00:00.000Z', revision: 3
  });
  ls.setItem(STORAGE_KEY, raw);
  storage.restoreMemoryCache(null);
  const loaded = storage.loadData();
  assert.strictEqual(loaded.customers.length, 1, 'M-037: الصف السليم فضل');
  assert.deepStrictEqual(loaded.invoices, [], 'M-037: القسم التالف ما وصلش للشغل');
  const q = storage.getLastQuarantineReport();
  assert.ok(q && q.sections.includes('invoices'), 'M-037: الحجر سمّى القسم التالف: ' + JSON.stringify(q));
  assert.ok(q.rescueKey && String(ls.getItem(q.rescueKey)).includes('CORRUPT-SECTION-MARKER'),
    'M-037: نسخة الإنقاذ شايلة الخام التالف');
  assert.ok(storage.isQuarantinePendingAck(), 'M-037: الكتابة التلقائية واقفة قبل الإقرار');
  assert.strictEqual(ls.getItem(STORAGE_KEY), raw, 'M-037: القرص ما اتكتبش فوقه تلقائياً');
  assert.ok(String(storage.getIntegrityNotice() || '').includes('invoices'),
    'M-037: التحذير ظاهر وباسم القسم');
  storage.dismissIntegrityNotice();
  assert.ok(!storage.isQuarantinePendingAck(), 'M-037: الإقرار بيفتح الكتابة تاني');
}
{
  // إعدادات/ترخيص بشكل مستحيل: نفس الحجر، مش تبديل افتراضي صامت
  const raw = JSON.stringify({
    ...makeData({ customers: [cust('c1', 'أحمد')] }),
    settings: 'CORRUPT-SETTINGS-MARKER', license: ['CORRUPT-LICENSE'],
    schemaVersion: 2, savedAt: '2026-12-01T00:00:00.000Z', revision: 3
  });
  ls.setItem(STORAGE_KEY, raw);
  storage.restoreMemoryCache(null);
  const loaded = storage.loadData();
  const q = storage.getLastQuarantineReport();
  assert.ok(q && q.sections.includes('settings') && q.sections.includes('license'),
    'M-037: إعدادات/ترخيص تالفين اتحجروا: ' + JSON.stringify(q));
  assert.ok(q.rescueKey && String(ls.getItem(q.rescueKey)).includes('CORRUPT-SETTINGS-MARKER'),
    'M-037: خام الإعدادات التالف في نسخة الإنقاذ');
  assert.ok(loaded.settings && typeof loaded.settings.name === 'string',
    'M-037: الشغل كمّل بالإعدادات الافتراضية');
  assert.strictEqual(ls.getItem(STORAGE_KEY), raw, 'M-037: القرص ما اتدهسش');
  storage.dismissIntegrityNotice();
}
{
  // قسم غايب أصلاً (بيانات قديمة) بيكمّل فاضي من غير حجر كاذب
  const n = storage.normalizeData({ customers: [cust('c1', 'أحمد')] });
  for (const k of ['customers', 'products', 'invoices', 'stockReceipts', 'auditLogs', 'expenses']) {
    assert.ok(Array.isArray(n[k]), `M-037: قسم غايب ${k} بقى قائمة`);
  }
  assert.strictEqual(n.customers.length, 1);
}

// ── ٢) M-049: الأرشيف محدوّد والقص مسجّل ويسافر ─────────────────────
const archEntry = (i: number, base = Date.UTC(2020, 0, 1)) => ({
  id: 'a' + i, action: 'x', entity: 'y', entityId: 'z', details: 'd' + i,
  timestamp: new Date(base + i * 60000).toISOString(), amount: 1
});
{
  // أرشيف قديم (قائمة صريحة) فوق السقف: التصدير الشامل حرفي (قرار
  // المالك: كل حرف) — ما بيقصّش ولا يقلّم المحلي؛ سقف الاحتفاظ
  // بيتنفذ عند كتابة الأرشيف (تدوير) بعدّاد صريح.
  const legacy = Array.from({ length: storage.AUDIT_ARCHIVE_CAP + 500 }, (_, i) => archEntry(i));
  ls.setItem(storage.AUDIT_ARCHIVE_KEY, JSON.stringify(legacy));
  const ds = storage.collectDeviceState();
  assert.strictEqual(ds.auditArchive.length, storage.AUDIT_ARCHIVE_CAP + 500,
    'M-049/E1033: التصدير شايل كل سطر موجود حرفيًا بلا قص');
  assert.ok(!ds.auditArchiveDropped, 'M-049: مفيش قص حصل فمفيش عدّاد مخترع');
  assert.strictEqual(storage.readAuditArchiveState().entries.length,
    storage.AUDIT_ARCHIVE_CAP + 500, 'M-049: التصدير ما قلّمش القرص');
  const bounded = storage.writeAuditArchiveBounded(legacy);
  assert.strictEqual(bounded.entries.length, storage.AUDIT_ARCHIVE_CAP,
    'M-049: كتابة الأرشيف محدوّدة بسقفها');
  assert.strictEqual(bounded.droppedCount, 500, 'M-049: عدّاد القص مسجّل');
  assert.strictEqual(bounded.droppedThrough, archEntry(499).timestamp,
    'M-049: أفق القص = أحدث سطر اتقص');
  assert.ok(bounded.entries.some((e: any) => e.id === 'a' + (storage.AUDIT_ARCHIVE_CAP + 499)),
    'M-049: الأحدث محفوظ');
  assert.ok(!bounded.entries.some((e: any) => e.id === 'a0'), 'M-049: الأقدم هو اللي اتقص');
  const onDisk = storage.readAuditArchiveState();
  assert.strictEqual(onDisk.entries.length, storage.AUDIT_ARCHIVE_CAP, 'M-049: القرص نفسه اتقلّم عند الكتابة');
  assert.strictEqual(onDisk.droppedCount, 500, 'M-049: العدّاد محفوظ على القرص');
  assert.strictEqual(storage.collectDeviceState().auditArchiveDropped, 500,
    'M-049: العدّاد يسافر في deviceState وإعادة التصدير ما بتعدّش تاني');

  // إعادة استيراد سطور مقصوصة: ما بترجعش ولا بتتعدّ تاني
  await storage.applyDeviceState({
    auditArchive: Array.from({ length: 10 }, (_, i) => archEntry(i)),
    auditArchiveDropped: 500, auditArchiveDroppedThrough: archEntry(499).timestamp
  });
  let st = storage.readAuditArchiveState();
  assert.strictEqual(st.entries.length, storage.AUDIT_ARCHIVE_CAP, 'M-049: المقصوص ما رجعش بالاستيراد');
  assert.strictEqual(st.droppedCount, 500, 'M-049: إعادة الاستيراد ما ضخّمتش العدّاد');

  // استيراد سطور أحدث من الكل: الاتحاد حرفي بلا قص عند الاستيراد
  // (كل حرف)، وسقف الاحتفاظ يتنفذ عند التدوير الجاي بعدّاده.
  const newer = Array.from({ length: 10 }, (_, i) => ({
    ...archEntry(i, Date.UTC(2021, 0, 1)), id: 'new' + i
  }));
  await storage.applyDeviceState({ auditArchive: newer, auditArchiveDropped: 0 });
  st = storage.readAuditArchiveState();
  assert.strictEqual(st.entries.length, storage.AUDIT_ARCHIVE_CAP + 10, 'M-049: الاتحاد حرفي كامل');
  assert.strictEqual(st.droppedCount, 500, 'M-049: الاستيراد ما قصّش فالعدّاد ثابت');
  assert.ok(st.entries.some((e: any) => e.id === 'new9'), 'M-049: المستورد الأحدث محفوظ');

  // addAudit فوق سقف السجل والأرشيف مليان: الأرشيف يفضل محدوّداً والعدّاد يزيد
  const manyAudit = Array.from({ length: storage.AUDIT_LOG_CAP }, (_, i) => ({
    id: 'log' + i, action: 'x', entity: 'y', entityId: 'z', details: 'd' + i,
    timestamp: new Date(Date.UTC(2022, 0, 1) + i * 60000).toISOString(), amount: 1
  }));
  const seedData = {
    ...makeData({ customers: [cust('c1', 'أحمد')], auditLogs: manyAudit }),
    savedAt: new Date().toISOString(), revision: 5, writeToken: 'seed-token'
  };
  ls.setItem(STORAGE_KEY, JSON.stringify(seedData));
  storage.restoreMemoryCache(JSON.parse(JSON.stringify(seedData)));
  assert.strictEqual(storage.addAudit('create', 'customer', 'c1', 'جديد'), true);
  assert.strictEqual(storage.loadData().auditLogs.length, storage.AUDIT_LOG_CAP,
    'M-049: السجل الأساسي عند سقفه');
  st = storage.readAuditArchiveState();
  assert.strictEqual(st.entries.length, storage.AUDIT_ARCHIVE_CAP,
    'M-049: الأرشيف فضل محدوّداً بعد ترحيل جديد');
  assert.ok(st.droppedCount >= 511, 'M-049: الترحيل فوق أرشيف مليان اتعدّ قصّه: ' + st.droppedCount);
  assert.strictEqual(storage.collectDeviceState().auditArchiveDropped, st.droppedCount,
    'M-049: العدّاد النهائي يسافر في التصدير');
}

// ── ٣) M-002: تكلفة الشراء مقنّعة والإدخال شغال ─────────────────────
{
  const React = await import('react');
  const { MemoryRouter } = await import('react-router-dom');
  const StockReceipts = (await import('../../src/pages/StockReceipts')).default;
  const Products = (await import('../../src/pages/Products')).default;
  const W = () => (globalThis as any).window;
  const D = () => (globalThis as any).document;
  const setVal = (el: any, v: string) => {
    const proto = W().HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v);
    el.dispatchEvent(new (W().Event)('input', { bubbles: true }));
  };
  const click = (el: any) => el.dispatchEvent(new (W().MouseEvent)('click', { bubbles: true }));
  const btnByText = (t: string) =>
    [...D().querySelectorAll('button')].find((b: any) => (b.textContent || '').includes(t));

  const shop = (profitPassword: string) => storage.normalizeData(makeData({
    settings: { name: 'محل', phone: '', address: '', currency: 'ج.م', profitPassword },
    representatives: [{ id: 'rep1', name: 'مندوب الشركة', company: '', phone: '', balance: 0 }],
    products: [{
      id: 'p1', name: 'صنف مبيد', tradeName: '', activeIngredient: '', company: '',
      concentration: '', unit: 'عبوة', purchasePrice: 777, salePrice: 1000,
      minStock: 0, currentStock: 5, category: 'insecticide', notes: '',
      createdAt: '2026-01-01', updatedAt: '2026-01-01'
    }],
    stockReceipts: [{
      id: 'r1', representativeId: 'rep1', representativeName: 'مندوب الشركة',
      date: '2026-12-01', notes: '', paidAmount: 100, totalValue: 1554,
      items: [{ productId: 'p1', productName: 'صنف مبيد', quantity: 2, unitCost: 777 }]
    }]
  }));
  const Page = () => React.createElement(MemoryRouter, null,
    React.createElement(StockReceipts, null), React.createElement(Products, null));

  // مقفول: لا تكلفة وحدة ولا إجمالي ولا سعر شراء صنف على الشاشة
  gate.lockProfit();
  setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(shop('hash-x')) } });
  storage.restoreMemoryCache(shop('hash-x'));
  let app = await renderApp(Page);
  let text = D().body.textContent || '';
  assert.ok(text.includes(gate.PROFIT_MASKED_VALUE), 'M-002: القناع ظاهر مكان التكلفة');
  assert.ok(!text.includes('٧٧٧') && !text.includes('777'), 'M-002: سعر الشراء مش على الشاشة وهي مقفولة');
  assert.ok(!text.includes('١٬٥٥٤') && !text.includes('1554'), 'M-002: إجمالي فاتورة الشراء مقنّع');
  assert.strictEqual(D().querySelector('[data-testid="product-purchase-p1"]')?.textContent,
    gate.PROFIT_MASKED_VALUE, 'M-002: سعر شراء الصنف مقنّع في الأصناف');

  // الإدخال شغال وهي مقفولة: فورم جديد، اختيار صنف (تعبئة مقنّعة)، إضافة سطر
  await app.act(async () => { click(btnByText('فاتورة شراء جديدة')); });
  const costInput: any = D().querySelector('input[placeholder="سعر شراء العبوة"]');
  assert.ok(costInput, 'M-002: خانة سعر الشراء موجودة للإدخال');
  assert.strictEqual(costInput.type, 'password', 'M-002: خانة التكلفة مقنّعة وهي مقفولة');
  const search: any = D().querySelector('input[placeholder="ابحث عن اسم الصنف..."]');
  await app.act(async () => { setVal(search, 'صنف'); });
  const pick = [...D().querySelectorAll('button')]
    .find((b: any) => (b.textContent || '').trim().startsWith('صنف مبيد'));
  assert.ok(pick, 'M-002: الصنف بيظهر في بحث الإدخال');
  await app.act(async () => { click(pick); });
  assert.strictEqual(costInput.type, 'password',
    'M-002: تعبئة سعر الشراء من الصنف ما بتبانش وهي مقفولة');
  const addBtn = [...D().querySelectorAll('button')]
    .find((b: any) => (b.textContent || '').trim() === 'إضافة');
  await app.act(async () => { click(addBtn); });
  text = D().body.textContent || '';
  assert.ok(text.includes('إجمالي الأصناف'), 'M-002: السطر اتضاف والإدخال ما اتعطّلش');
  assert.ok(!text.includes('٧٧٧') && !text.includes('777'),
    'M-002: سطر الإدخال وإجماليه مقنّعين بعد الإضافة');
  await app.unmount();

  // فتح جلسة الأرباح بيفتح نفس الأسطح لنفس المهلة
  gate.unlockProfit();
  setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(shop('hash-x')) } });
  storage.restoreMemoryCache(shop('hash-x'));
  app = await renderApp(Page);
  text = D().body.textContent || '';
  assert.ok(text.includes('٧٧٧'), 'M-002: بعد فتح الجلسة سعر الشراء ظاهر');
  await app.unmount();

  // U-15: بلا كلمة سر أصلاً = مقفول افتراضيًا، وفتح جلسة ما بيفتحوش
  gate.lockProfit();
  assert.strictEqual(gate.profitGateLocked({ profitPassword: '' }), true,
    'U-15: بلا كلمة سر البوابة مقفولة');
  setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(shop('')) } });
  storage.restoreMemoryCache(shop(''));
  app = await renderApp(Page);
  text = D().body.textContent || '';
  assert.ok(text.includes(gate.PROFIT_MASKED_VALUE), 'U-15: بلا كلمة سر القناع ظاهر');
  assert.ok(!text.includes('٧٧٧') && !text.includes('777'),
    'U-15: بلا كلمة سر سعر الشراء مش على الشاشة');
  assert.strictEqual(D().querySelector('[data-testid="product-purchase-p1"]')?.textContent,
    gate.PROFIT_MASKED_VALUE, 'U-15: سعر شراء الصنف مقنّع بلا كلمة سر');
  await app.unmount();
  gate.unlockProfit();
  assert.strictEqual(gate.profitGateLocked({ profitPassword: '' }), true,
    'U-15: فتح جلسة ما بيفتحش بلا كلمة معيّنة');
  setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(shop('')) } });
  storage.restoreMemoryCache(shop(''));
  app = await renderApp(Page);
  text = D().body.textContent || '';
  assert.ok(!text.includes('٧٧٧') && !text.includes('777'),
    'U-15: بعد فتح جلسة وبلا كلمة لسه مقنّع');
  await app.unmount();
  gate.lockProfit();
}

console.log('PASS e999: قسم تالف في المرآة بيتحجر بإنقاذ · أرشيف تدقيق محدوّد بعدّاد قص يسافر · تكلفة شراء مقنّعة ببوابة الأرباح والإدخال شغال');
