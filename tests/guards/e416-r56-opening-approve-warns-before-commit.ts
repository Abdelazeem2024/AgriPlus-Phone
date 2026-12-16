/**
 * E416 (r56 / AGP-114 · C-16): على الشاشة نفسها — الدوسة على «اعتماد المستند»
 * لازم تعرض التحذيرات وتاخد موافقة **قبل** أي كتابة. على r51 الاعتماد بيكتب
 * الأول والتحذير بيوصل بعد كده، يعني المستخدم داس وهو مش شايف إن المخزون هيتضاعف.
 *
 * الحارس بيدوس الزرار الحقيقي على شاشة بضاعة أول المدة، والموافقة بترجّع «لأ»،
 * وبعدها بيقيس إن المستند فضل مسودة والمخزون ما اتحركش، وإن نص التحذير كان في
 * السؤال اللي اتسأل **قبل** الدوسة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData, STORAGE_KEY } from './lib/harness';

const now = '2026-12-01T00:00:00.000Z';
const product = { id: 'p1', name: 'سماد يوريا', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'شيكارة', purchasePrice: 15, salePrice: 20, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now } as any;
const doc = {
  id: 'opn1', number: 'OPN-2026-0001', date: '2026-01-01', status: 'draft',
  createdAt: now, updatedAt: now, notes: '',
  lines: [{ id: 'l1', productId: 'p1', productName: 'سماد يوريا', unit: 'شيكارة', quantity: 2, unitCost: 15, costKnown: true, supplierCompany: '', representativeId: '', representativeName: '', batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي' }]
} as any;

setupDom({});
const W = () => (globalThis as any);
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData({
  products: [product],
  openingStockDocs: [doc],
  // محل شغّال: استلام مسجّل بالفعل ⇒ التحذير واجب قبل الاعتماد
  stockReceipts: [{ id: 'sr1', number: 'SR-1', date: '2026-01-01', representativeId: 'r1', representativeName: 'مندوب', totalValue: 150, items: [{ productId: 'p1', productName: 'سماد يوريا', quantity: 10, unitCost: 15 }] }] as any,
  stockMovements: [{ id: 'm1', createdAt: now, productId: 'p1', productName: 'سماد يوريا', type: 'in', quantity: 10, reference: 'sr1', date: '2026-01-01', notes: 'استلام' }] as any
})));

const asked: string[] = [];
// الشاشة بتنادي window.confirm — لازم نركّبه على الـwindow نفسه مش على globalThis
W().window.confirm = (msg?: string) => { asked.push(String(msg || '')); return false; }; // المستخدم قال «لأ»
W().window.alert = () => {};

const React = await import('react');
const { MemoryRouter } = await import('react-router-dom');
const Page = (await import('../../src/pages/OpeningStock')).default;
const Wrap = () => React.createElement(MemoryRouter, null, React.createElement(Page));
const app = await renderApp(Wrap);
const D = () => (globalThis as any).document;

// افتح المستند من القائمة
const openBtn: any = [...D().querySelectorAll('button')].find((b: any) => /فتح/.test(String(b.textContent || '')));
assert.ok(openBtn, 'زرار «فتح» للمستند موجود');
await app.act(async () => {
  openBtn.dispatchEvent(new (W().MouseEvent)('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 60));
});

const approveBtn: any = [...D().querySelectorAll('button')].find((b: any) => /اعتماد المستند/.test(String(b.textContent || '')));
assert.ok(approveBtn, 'زرار «اعتماد المستند» موجود');

const stockBefore = (savedData() || {}).products.find((p: any) => p.id === 'p1').currentStock;
await app.act(async () => {
  approveBtn.dispatchEvent(new (W().MouseEvent)('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 80));
});

assert.ok(asked.length > 0, 'التحذيرات بتتعرض في سؤال قبل الاعتماد، مش بعده — مفيش سؤال خالص');
assert.ok(asked.some(m => m.includes('حركة مخزون')),
  'والسؤال فيه تحذير السياق نفسه: ' + JSON.stringify(asked.map(m => m.slice(0, 120))));

const after = savedData() || {};
const docAfter = (after.openingStockDocs || []).find((d: any) => d.id === 'opn1');
assert.strictEqual(docAfter.status, 'draft', 'المستخدم قال «لأ» ⇒ المستند فضل مسودة (كان بيتعمد قبل ما يتسأل)');
assert.strictEqual(after.products.find((p: any) => p.id === 'p1').currentStock, stockBefore,
  'والمخزون ما اتحركش — التحذير سبق الكتابة');

await app.unmount();
console.log('PASS e416: شاشة أول المدة بتحذّر قبل الاعتماد، والرفض بيمنع الكتابة');
