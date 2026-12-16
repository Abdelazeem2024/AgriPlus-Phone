/**
 * E924 (AGP-089): ذرّية الحفظ، وجلسة جديدة على قاعدة موجودة **بتكتب عادي**.
 *
 * التاريخ (مهم): المحاولة الأولى كانت بتخلّي «الأساس مش معروف ⇒ رفض»، وده قفل
 * الحفظ في التطبيق كله (٧ حراس ولّعوا أحمر: الترخيص ما بيتفعّلش، الفاتورة ما
 * بتتحفظش، «مسح الكل» ما بينجحش). التصحيح: الأساس بيتظبط عند التحميل، والرفض
 * بيمشي من `decideSave` (القرص أحدث من اللي فتحته) — مش من غياب الأساس.
 *
 * المقيس هنا:
 *   أ) جلسة **جديدة** على قرص فيه بيانات ⇒ الحفظ **ينجح**.
 *   ب) جلسة فتحت نسخة قديمة، وجلسة تانية كتبت بعدها ⇒ الحفظ **يترفض**.
 *   ج) عمليتين حفظ متزامنتين ⇒ **واحدة ورا التانية** (مفيش تداخل بين الفحص والكتابة).
 *
 * الحارس ده ملفي: e924-r59-save-atomic-baseline.ts
 */
import assert from 'node:assert';
import { setupDom, STORAGE_KEY } from './lib/harness';

console.log('GUARD e924 · AGP-089 · ملف: e924-r59-save-atomic-baseline.ts · بيقيس: ذرّية الحفظ + جلسة جديدة بتكتب');
process.env.NODE_ENV = 'test';
setupDom({});
const W = () => (globalThis as any);
const st: any = await import('../../src/db/storage');

const empty = () => ({
  products: [], invoices: [], collections: [], returns: [], customers: [],
  representatives: [], payments: [], stockReceipts: [], stockMovements: [],
  representativeReturns: [], auditLogs: [], openingStockDocs: []
});

// ── أ) جلسة جديدة على قرص فيه بيانات ⇒ الحفظ ينجح ─────────────────────────
W().localStorage.clear();
W().localStorage.setItem(STORAGE_KEY, JSON.stringify({
  ...empty(), savedAt: new Date(Date.now() - 60000).toISOString(), revision: 3
}));
const dataA: any = st.loadData();
dataA.customers = [{ id: 'c1', name: 'عميل' }];
const savedA = st.saveData(dataA);
assert.strictEqual(savedA, true, 'جلسة جديدة على قاعدة موجودة ⇒ الحفظ لازم ينجح (مش يتقفل)');

// ── ب) جلسة قديمة بعد ما جلسة تانية كتبت ⇒ رفض ───────────────────────────
W().localStorage.clear();
W().localStorage.setItem(STORAGE_KEY, JSON.stringify({
  ...empty(), savedAt: new Date(Date.now() - 60000).toISOString(), revision: 5
}));
const stale: any = st.loadData();           // أساس = النسخة القديمة
// جلسة تانية كتبت بعدها
W().localStorage.setItem(STORAGE_KEY, JSON.stringify({
  ...empty(), savedAt: new Date().toISOString(), revision: 9
}));
stale.customers = [{ id: 'c2', name: 'عميل تاني' }];
const savedB = st.saveData(stale);
assert.strictEqual(savedB, false, 'كاتب معاه نسخة أقدم من اللي على القرص ⇒ الحفظ يترفض');

// ── ج) عمليتان حفظ متزامنتان ⇒ واحدة ورا التانية ─────────────────────────
W().localStorage.clear();
const order: string[] = [];
W().window.electronAPI = {
  dbLoad: async () => ({ success: true, data: null }),
  dbSave: async (d: any) => {
    order.push('start:' + (d?.tag || '?'));
    await new Promise((r) => setTimeout(r, 30));
    order.push('end:' + (d?.tag || '?'));
    return { success: true };
  }
};
st.noteSessionBaseline({ savedAt: new Date().toISOString() });
const base: any = st.loadData();
await Promise.all([
  st.saveDataToSqlite({ ...base, tag: 'a' }),
  st.saveDataToSqlite({ ...base, tag: 'b' })
]);
assert.deepStrictEqual(order, ['start:a', 'end:a', 'start:b', 'end:b'],
  'عمليتين حفظ ما بيتداخلوش — الترتيب المقاس: ' + JSON.stringify(order));

console.log('PASS E924 (AGP-089 · ملف e924-r59-save-atomic-baseline.ts): جلسة جديدة بتكتب عادي · الكاتب القديم بيترفض · والعمليات المتزامنة مش بتتداخل');
