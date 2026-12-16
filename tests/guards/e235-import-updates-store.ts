/** E235 (R18): استيراد ناجح بيحدّث حالة المتجر فورًا — والحفظة العادية اللي بعده ما بترجّعش القديم. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData, STORAGE_KEY } from './lib/harness';
import { importFromJSON } from '../../src/db/storage';
const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'قديم', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }]
});
setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
assert.strictEqual(store.data.customers.length, 1, 'البداية 1 عميل');
const incoming: any = makeData({
  customers: [
    { id: 'n1', name: 'أ', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now },
    { id: 'n2', name: 'ب', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now },
    { id: 'n3', name: 'ج', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }
  ]
});
let res: any;
await app.act(async () => { res = await importFromJSON(JSON.stringify(incoming)); });
assert.strictEqual(res.success, true, 'الاستيراد نجح: ' + res.message);
assert.strictEqual(savedData().customers.length, 3, 'القرص فيه 3 عملاء');
const ctxAfter = app.ctx() as any;
assert.strictEqual(ctxAfter.data.customers.length, 3, `حالة المتجر 3 عملاء — طلعت ${ctxAfter.data.customers.length}`);
// حفظة عادية بعد كده ما ترجّعش القديم
await app.act(async () => { store.updateSettings({ companyName: 'اختبار' } as any); });
const disk = JSON.parse((globalThis as any).window.localStorage.getItem(STORAGE_KEY) || '{}');
assert.strictEqual((disk.customers || []).length, 3, `القرص فضل 3 بعد حفظة عادية — طلع ${(disk.customers || []).length}`);
console.log('PASS E235: الاستيراد حدّث المتجر فورًا (3 عملاء) والحفظة العادية ما رجّعتش القديم');
