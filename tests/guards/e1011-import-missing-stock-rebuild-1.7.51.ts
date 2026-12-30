/**
 * E1011 (محاكاة EC-01..62 على الهاتف 1.7.51): ملف مشترك كمبيوتر+هاتف
 * بلا currentStock على الأصناف وبلا inventoryLayers كان بيستورد والمخزون
 * undefined والطبقات فاضية ⇒ أول بيع بعد الاستيراد مجهول التكلفة والمخزون
 * NaN. الإصلاح يعيد بناء الرف/الطبقات FIFO من المستندات في normalizeData،
 * ولا يلمس costAtSale المختومة (ربح قديم ثابت) ولا صنفًا رصيده موجود.
 * أرقام من ملف EC نفسه: p05 مخزون 155، p02 ‏59.189 (بيع 2024 قبل
 * الاستلام لا يخصم منه)، p03 صفر (بيع فوق المتاح)، p06 سبع وحدات
 * (5@66 + مرتجع 2@63.14)، p11 ‏50000@33.333.
 */
import assert from 'node:assert';
import { setupDom, makeData } from './lib/harness';

process.env.NODE_ENV = 'test';
setupDom({});
const storage: any = await import('../../src/db/storage');
const { rebuildMissingStock } = await import('../../src/lib/importStockRebuild');

const eq = (a: any, b: number, label: string) =>
  assert.ok(Math.abs(Number(a) - b) < 0.0005, `${label}: طلع ${a} والمتوقع ${b}`);
const now = '2026-01-01T10:00:00.000Z';
const prod = (id: string, extra: any = {}) => ({
  id, name: id, unit: 'عبوة', purchasePrice: 10, salePrice: 20, createdAt: now, ...extra
});
const data: any = makeData({
  products: [prod('p05'), prod('p02'), prod('p03'), prod('p06'), prod('p11'),
    prod('keep', { currentStock: -2, minStock: 3 }), prod('empty')],
  representatives: [{ id: 'rep-01', name: 'شركة', createdAt: now }],
  stockReceipts: [
    { id: 'r-p05', representativeId: 'rep-01', date: '2026-01-06', createdAt: '2026-01-06T09:00:00.000Z', totalValue: 10080, paidAmount: 0,
      items: [{ productId: 'p05', quantity: 210, unitCost: 48 }] },
    { id: 'r-p02', representativeId: 'rep-01', date: '2026-01-06', createdAt: '2026-01-06T09:00:00.000Z', totalValue: 4000, paidAmount: 0,
      items: [{ productId: 'p02', quantity: 200, unitCost: 20 }] },
    { id: 'r-p03', representativeId: 'rep-01', date: '2026-01-09', createdAt: '2026-01-09T09:00:00.000Z', totalValue: 1500, paidAmount: 0,
      items: [{ productId: 'p03', quantity: 5, unitCost: 300 }] },
    { id: 'r-p06a', representativeId: 'rep-01', date: '2026-01-05', createdAt: '2026-01-05T09:00:00.000Z', totalValue: 348, paidAmount: 0,
      items: [{ productId: 'p06', quantity: 6, unitCost: 58 }] },
    { id: 'r-p06b', representativeId: 'rep-01', date: '2026-01-20', createdAt: '2026-01-20T09:00:00.000Z', totalValue: 244, paidAmount: 0,
      items: [{ productId: 'p06', quantity: 4, unitCost: 61 }] },
    { id: 'r-p06c', representativeId: 'rep-01', date: '2026-02-02', createdAt: '2026-02-02T09:00:00.000Z', totalValue: 660, paidAmount: 0,
      items: [{ productId: 'p06', quantity: 10, unitCost: 66 }] },
    { id: 'r-p11', representativeId: 'rep-01', date: '2026-01-08', createdAt: '2026-01-08T09:00:00.000Z', totalValue: 4999950, paidAmount: 0,
      items: [{ productId: 'p11', quantity: 150000, unitCost: 33.333 }] }
  ],
  invoices: [
    { id: 'i-p02-old', number: 'EC-INV-048', customerId: 'c1', date: '2024-02-29', createdAt: '2024-02-29T10:00:00.000Z',
      items: [{ productId: 'p02', quantity: 1, unitPrice: 30, total: 30, costAtSale: null }], subtotal: 30, discount: 0, total: 30 },
    { id: 'i-p02', number: 'I2', customerId: 'c1', date: '2026-02-01', createdAt: '2026-02-01T10:00:00.000Z',
      items: [{ productId: 'p02', quantity: 141.811, unitPrice: 30, total: 4254.33, costAtSale: 20 }], subtotal: 4254.33, discount: 0, total: 4254.33 },
    { id: 'i-p05', number: 'I5', customerId: 'c1', date: '2026-02-01', createdAt: '2026-02-01T10:00:00.000Z',
      items: [{ productId: 'p05', quantity: 71, unitPrice: 60, total: 4260, costAtSale: 48 }], subtotal: 4260, discount: 0, total: 4260 },
    { id: 'i-p03', number: 'I3', customerId: 'c1', date: '2026-03-17', createdAt: '2026-03-17T10:00:00.000Z',
      items: [{ productId: 'p03', quantity: 7, unitPrice: 365, total: 2555, costAtSale: null }], subtotal: 2555, discount: 0, total: 2555 },
    { id: 'i-p06a', number: 'I6a', customerId: 'c1', date: '2026-03-13', createdAt: '2026-03-13T10:00:00.000Z',
      items: [{ productId: 'p06', quantity: 6, unitPrice: 75, total: 450, costAtSale: 58 }], subtotal: 450, discount: 0, total: 450 },
    { id: 'i-p06b', number: 'EC-INV-036', customerId: 'c1', date: '2026-03-14', createdAt: '2026-03-14T10:00:00.000Z',
      items: [{ productId: 'p06', quantity: 7, unitPrice: 75, total: 525, costAtSale: 63.14 }], subtotal: 525, discount: 0, total: 525 },
    { id: 'i-p06c', number: 'EC-INV-037', customerId: 'c1', date: '2026-03-16', createdAt: '2026-03-16T10:00:00.000Z',
      items: [{ productId: 'p06', quantity: 2, unitPrice: 75, total: 150, costAtSale: 66 }], subtotal: 150, discount: 0, total: 150 },
    { id: 'i-p11', number: 'EC-INV-034', customerId: 'c1', date: '2026-03-11', createdAt: '2026-03-11T10:00:00.000Z',
      items: [{ productId: 'p11', quantity: 100000, unitPrice: 40, total: 4000000, costAtSale: 33.33 }], subtotal: 4000000, discount: 0, total: 4000000 }
  ],
  returns: [
    { id: 'ret-p05', invoiceId: 'i-p05', customerId: 'c1', date: '2026-02-02', createdAt: '2026-02-02T15:00:00.000Z',
      items: [{ productId: 'p05', quantity: 18, unitPrice: 60, total: 1080, costAtSale: 48 }], total: 1080, totalCost: 864, refundAmount: 0 },
    { id: 'ret-p02', invoiceId: 'i-p02', customerId: 'c1', date: '2026-02-02', createdAt: '2026-02-02T15:00:00.000Z',
      items: [{ productId: 'p02', quantity: 1, unitPrice: 30, total: 30, costAtSale: 20 }], total: 30, totalCost: 20, refundAmount: 0 },
    { id: 'ret-013', invoiceId: 'i-p06b', customerId: 'c1', date: '2026-03-15', createdAt: '2026-03-15T15:00:00.000Z',
      items: [{ productId: 'p06', quantity: 2, unitPrice: 75, total: 150, costAtSale: 63.14 }], total: 150, totalCost: 126.29, refundAmount: 0 }
  ],
  representativeReturns: [
    { id: 'rrt-001', representativeId: 'rep-01', date: '2026-03-12', createdAt: '2026-03-12T17:00:00.000Z',
      items: [{ productId: 'p05', quantity: 2, unitCost: 48 }], totalValue: 96 }
  ],
  inventoryLayers: []
});

const out = storage.normalizeData(JSON.parse(JSON.stringify(data)));
const stock = (id: string) => out.products.find((p: any) => p.id === id).currentStock;
const layers = (id: string) => out.inventoryLayers.filter((l: any) => l.productId === id);
eq(stock('p05'), 155, 'p05 ‏210-71+18-2');
eq(stock('p02'), 59.189, 'p02 بيع 2024 قبل الاستلام لا يخصم منه');
eq(stock('p03'), 0, 'p03 بيع فوق المتاح يقف عند صفر');
eq(stock('p06'), 7, 'p06');
eq(layers('p06').reduce((s: number, l: any) => s + l.quantity * l.unitCost, 0), 456.28, 'p06 قيمة الطبقات 5@66+2@63.14');
eq(stock('p11'), 50000, 'p11');
eq(layers('p11')[0].unitCost, 33.333, 'طبقة p11 بتكلفة الاستلام الدقيقة');
eq(stock('keep'), -2, 'رصيد موجود سالب لا يُلمس');
eq(stock('empty'), 0, 'صنف بلا مستندات صفر لا undefined');
eq(out.products.find((p: any) => p.id === 'p05').minStock, 0, 'minStock الغايب صفر');
// الربح القديم المختوم لا يتغير: 33.33 تفضل 33.33 ولا إعادة FIFO إلى 33.333
eq(out.invoices.find((i: any) => i.number === 'EC-INV-034').items[0].costAtSale, 33.33, 'costAtSale المختومة ثابتة');
// idempotent: تطبيع تاني لا يكرر طبقات ولا يغير أرقام
const again = storage.normalizeData(JSON.parse(JSON.stringify(out)));
assert.equal(again.inventoryLayers.length, out.inventoryLayers.length, 'لا تكرار طبقات');
eq(again.products.find((p: any) => p.id === 'p05').currentStock, 155, 'idempotent p05');
// الدالة وحدها على بيانات سليمة لا تغير شيئًا
const healthy = { products: [prod('x', { currentStock: 4, minStock: 1 })], inventoryLayers: [] };
assert.equal(rebuildMissingStock(healthy), healthy, 'بيانات سليمة ترجع كما هي');

console.log('PASS E1011: مخزون غايب يتبني FIFO من المستندات (155/59.189/0/7/50000) · طبقات بقيمة دقيقة · costAtSale المختومة ثابتة · idempotent');
