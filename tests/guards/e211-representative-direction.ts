/**
 * E211 (R38b): اتجاه رصيد المندوب — بيقيس المعنى مش النص.
 * القاعدة (تصحيح المالك ١٤ ديسمبر ٨:٤٧ م): المندوب دائن للمحل.
 * موجب ⇒ المستحق للمندوب على المحل · سالب ⇒ المستحق للمحل على المندوب · صفر ⇒ مسدَّد.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';
import { understandAndExecute } from '../../src/lib/aiEngine';
import { repBalance } from '../../src/lib/repBalance';
import { restoreMemoryCache } from '../../src/db/storage';

const now = '2026-12-13T00:00:00.000Z';
const rep = (id: string, name: string) => ({ id, name, phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now });
const prod = (id: string, name: string, purchasePrice: number, salePrice: number) => ({ id, name, tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice, salePrice, minStock: 0, currentStock: 0, category: 'insecticide' as const, notes: '', createdAt: now, updatedAt: now });

function seedWith(received: number, paidAmount: number) {
  const seed: any = makeData({ representatives: [rep('r1', 'مندوب')], products: [prod('p1', 'مانع', 100, 150)], inventoryLayers: [] });
  seed.stockReceipts = received > 0 ? [{
    id: 'sr1', representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-02', notes: '',
    items: [{ productId: 'p1', productName: 'مانع', quantity: received / 100, unitCost: 100 }],
    totalValue: received, paidAmount: 0
  }] : [];
  seed.payments = paidAmount > 0
    ? [{ id: 'pay1', representativeId: 'r1', representativeName: 'مندوب', amount: paidAmount, date: '2026-12-03', notes: 'دفعة' }]
    : [];
  return seed;
}

const txt = () => ((globalThis as any).document.body.textContent || '').replace(/\s+/g, ' ');

async function screenText(seed: any) {
  restoreMemoryCache(null as any);
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  restoreMemoryCache(seed as any);
  const React = await import('react');
  const { MemoryRouter, Routes, Route } = await import('react-router-dom');
  const Page = (await import('../../src/pages/RepresentativeStatement')).default;
  const app = await renderApp(() => React.createElement(MemoryRouter, { initialEntries: ['/representatives/r1/statement'] },
    React.createElement(Routes, null, React.createElement(Route, { path: '/representatives/:id/statement', element: React.createElement(Page) }))));
  const body = txt();
  await app.unmount();
  return body;
}

function directionOf(text: string): number {
  const t = String(text || '');
  const repClaim = /المستحق للمندوب[^:،.]{0,30}على المحل|المحل مديون للمندوب/.test(t);
  const shopClaim = /المستحق للمحل[^:،.]{0,30}على المندوب|المندوب مديون للمحل/.test(t);
  if (repClaim && !shopClaim) return 1;
  if (shopClaim && !repClaim) return -1;
  if (repClaim && shopClaim) return 98;
  if (/مسدَّد|مسدد/.test(t)) return 0;
  return 98;
}

(async () => {
  {
    const seed = seedWith(1000, 500);
    const bal = repBalance(seed as any, 'r1').balance;
    assert.strictEqual(Number(bal.toFixed(2)), 500, `الرصيد +٥٠٠ — طلع ${bal}`);
    const body = await screenText(seed);
    assert.strictEqual(directionOf(body), 1, `الكشف: موجب ⇒ المستحق للمندوب على المحل — ${body.slice(0, 160)}`);
    const ai: any = understandAndExecute('كشف حساب المندوب مندوب', seed as any);
    assert.ok(ai && ai.summary, 'المساعد بيرد على كشف المندوب');
    assert.strictEqual(directionOf(String(ai.summary)), 1, `المساعد بنفس الاتجاه: ${String(ai.summary).slice(0, 110)}`);
  }
  {
    const seed = seedWith(1000, 1200);
    const bal = repBalance(seed as any, 'r1').balance;
    assert.strictEqual(Number(bal.toFixed(2)), -200, `الرصيد −٢٠٠ — طلع ${bal}`);
    const body = await screenText(seed);
    assert.strictEqual(directionOf(body), -1, `الكشف: سالب ⇒ المستحق للمحل على المندوب — ${body.slice(0, 160)}`);
    const ai: any = understandAndExecute('كشف حساب المندوب مندوب', seed as any);
    assert.strictEqual(directionOf(String(ai.summary)), -1, `المساعد بنفس الاتجاه: ${String(ai.summary).slice(0, 110)}`);
  }
  {
    const seed = seedWith(1000, 1000);
    const bal = repBalance(seed as any, 'r1').balance;
    assert.strictEqual(Number(bal.toFixed(2)), 0, `الرصيد صفر — طلع ${bal}`);
    const body = await screenText(seed);
    assert.strictEqual(directionOf(body), 0, `الكشف: صفر ⇒ مسدَّد — ${body.slice(0, 160)}`);
    const ai: any = understandAndExecute('كشف حساب المندوب مندوب', seed as any);
    assert.strictEqual(directionOf(String(ai.summary)), 0, `المساعد: صفر ⇒ مسدَّد: ${String(ai.summary).slice(0, 110)}`);
  }
  console.log('PASS E211: موجب ⇒ المستحق للمندوب على المحل · سالب ⇒ المستحق للمحل على المندوب · صفر ⇒ مسدَّد — في الكشف والمساعد');
})().then(() => process.exit(0)).catch(e => { console.error('FAIL e211: ' + (e && e.message)); process.exit(1); });
