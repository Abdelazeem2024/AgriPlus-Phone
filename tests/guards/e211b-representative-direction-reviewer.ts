/**
 * E211 (R38، مصحَّح ١٤ ديسمبر ٨:٤٧م): اتجاه رصيد المندوب — الحارس بيقيس **المعنى**.
 *
 * القاعدة (قاعدة المالك ١١ ديسمبر، أكّدها عبدالعظيم ١٤ ديسمبر ٨:٤٧م):
 * المندوب مندوب شركة المبيدات **والمحل بيشتري منه** ⇒
 *   · رصيد موجب (استلم أكتر مما دفع) ⇒ **المستحق للمندوب على المحل** (المحل مديون للمندوب).
 *   · رصيد سالب (دفع أكتر مما استلم) ⇒ **المستحق للمحل على المندوب**.
 *   · صفر ⇒ مسدَّد.
 * الشاشة والمساعد لازم يقولوا نفس الاتجاه، والأعمدة لازم تطابقه:
 * «بضاعة مستلمة» دائن للمحل (التزام عليه)، «مرتجعات + مدفوعات» مدين للمحل.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';
import { understandAndExecute } from '../../src/lib/aiEngine';
import { repBalance } from '../../src/lib/repBalance';
import { restoreMemoryCache } from '../../src/db/storage';

const now = '2026-12-13T00:00:00.000Z';
const D = (s: string) => '2026-12-' + s;
const rep = (id: string, name: string) => ({ id, name, phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now });
const prod = (id: string, name: string, purchasePrice: number, salePrice: number, currentStock = 0) => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice, salePrice, minStock: 0, currentStock, category: 'insecticide' as const, notes: '', createdAt: now, updatedAt: now
});

function seedWith(receiptTotal: number, paidAmount: number, payment: number) {
  const seed: any = makeData({ representatives: [rep('r1', 'مندوب')], products: [prod('p1', 'مانع', 100, 150, 0)], inventoryLayers: [] });
  seed.stockReceipts = receiptTotal > 0 ? [{
    id: 'sr1', representativeId: 'r1', representativeName: 'مندوب', date: D('02'), notes: '',
    items: [{ productId: 'p1', productName: 'مانع', quantity: receiptTotal / 100, unitCost: 100 }],
    totalValue: receiptTotal, paidAmount
  }] : [];
  // التطبيق بيسجّل المسدد مع الاستلام كصف دفعة (زي addStockReceipt)
  const pays: any[] = [];
  if (paidAmount > 0) pays.push({ id: 'pay0', representativeId: 'r1', representativeName: 'مندوب', amount: paidAmount, date: D('02'), notes: 'مسدد مع فاتورة استلام sr1' });
  if (payment > 0) pays.push({ id: 'pay1', representativeId: 'r1', representativeName: 'مندوب', amount: payment, date: D('03'), notes: 'دفعة نقدية' });
  seed.payments = pays;
  return seed;
}

const txt = () => ((globalThis as any).document.body.textContent || '').replace(/\s+/g, ' ');

async function statementBody(seed: any) {
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  restoreMemoryCache(seed as any); // ذاكرة التحميل موديول-ليڤل — بلا التصفير بتقرا بيانات الحالة السابقة
  const React = await import('react');
  const { MemoryRouter, Routes, Route } = await import('react-router-dom');
  const Page = (await import('../../src/pages/RepresentativeStatement')).default;
  const app = await renderApp(() => React.createElement(MemoryRouter, { initialEntries: ['/representatives/r1/statement'] },
    React.createElement(Routes, null, React.createElement(Route, { path: '/representatives/:id/statement', element: React.createElement(Page) }))));
  const body = txt();
  await app.unmount();
  return body;
}

/** 1 = المستحق للمندوب على المحل (موجب) · -1 = المستحق للمحل على المندوب (سالب) · 0 = مسدَّد · 90 = مش مفهوم */
function directionOf(text: string): number {
  // نص الشاشة فيه محارف اتجاه مخفية (RLM/LRM/ALM) بتكسر أي مطابقة حرفية — بتتشال الأول
  const t = String(text || '').replace(/[\u200e\u200f\u200b-\u200d\u202a-\u202e\u2066-\u2069\u061c\ufeff]/g, '');
  // صفر الأول: «لا يوجد مستحق للمندوب … على المحل» بيشبه صيغة الموجب لكنه مسدَّد
  if (/لا يوجد مستحق|مسدَّد|مسدد بالكامل/.test(t)) return 0;
  const repOwed = /المستحق للمندوب[^:،.]{0,34}على المحل/.test(t) || /المحل[^:،.]{0,24}مدي(?:ون|ن) للمندوب/.test(t);
  const shopOwed = /المستحق للمحل[^:،.]{0,24}على المندوب/.test(t) || /المندوب[^:،.]{0,24}مدي(?:ون|ن) للمحل/.test(t);
  if (repOwed && !shopOwed) return 1;
  if (shopOwed && !repOwed) return -1;
  return 90;
}

(async () => {
  // ١) موجب: استلام ١٠٠٠، مسدد ٤٠٠، دفعة ١٠٠ ⇒ +٥٠٠ والمستحق للمندوب على المحل
  {
    const seed = seedWith(1000, 400, 100);
    const bal = repBalance(seed as any, 'r1').balance;
    assert.strictEqual(bal, 500, `الرصيد الموجب ${bal} — لازم ٥٠٠ (مستلم ١٠٠٠ − مسدد ٤٠٠ − دفعة ١٠٠)`);
    const body = await statementBody(seed);
    assert.strictEqual(directionOf(body), 1, 'كشف المندوب: رصيد موجب ⇒ المستحق للمندوب على المحل — النص: ' + body.slice(0, 220));
    // R38b (تعليمات المالك ٨:٥٠ م): نص العمود بقى «بضاعة استلمها المحل (تزيد اللي
    // للمندوب)». الحارس بيقبل الصياغتين والحكم واحد: البضاعة تزيد اللي للمندوب.
    assert.ok(/بضاعة (مستلمة|استلمها المحل)/.test(body) && /تزيد اللي للمندوب|دائن/.test(body), 'عمود البضاعة بيزيد اللي للمندوب — النص: ' + body.slice(0, 160));
    const ai: any = understandAndExecute('كشف حساب المندوب مندوب', seed as any);
    assert.ok(ai && ai.summary, 'المساعد بيرد على كشف المندوب');
    assert.strictEqual(directionOf(String(ai.summary)), 1, 'المساعد بنفس اتجاه الشاشة: ' + String(ai.summary).slice(0, 120));
  }
  // ٢) سالب: استلام ١٠٠٠ ودفع ١٢٠٠ ⇒ −٢٠٠ والمستحق للمحل على المندوب
  {
    const seed = seedWith(1000, 0, 1200);
    const bal = repBalance(seed as any, 'r1').balance;
    assert.strictEqual(bal, -200, `الرصيد السالب ${bal} — لازم −٢٠٠`);
    const body = await statementBody(seed);
    assert.strictEqual(directionOf(body), -1, 'كشف المندوب: رصيد سالب ⇒ المستحق للمحل على المندوب — النص: ' + body.slice(0, 220));
    const ai: any = understandAndExecute('كشف حساب المندوب مندوب', seed as any);
    assert.strictEqual(directionOf(String(ai.summary)), -1, 'المساعد بنفس اتجاه الشاشة: ' + String(ai.summary).slice(0, 120));
  }
  // ٣) صفر
  {
    const seed = seedWith(1000, 0, 1000);
    const bal = repBalance(seed as any, 'r1').balance;
    assert.strictEqual(bal, 0, `الرصيد ${bal} — لازم ٠`);
    const body = await statementBody(seed);
    assert.strictEqual(directionOf(body), 0, 'كشف المندوب: صفر ⇒ مسدَّد');
    const ai: any = understandAndExecute('كشف حساب المندوب مندوب', seed as any);
    assert.strictEqual(directionOf(String(ai.summary)), 0, 'المساعد: صفر ⇒ مسدَّد: ' + String(ai.summary).slice(0, 120));
  }
  console.log('PASS E211: الرصيد = مستلم − مرتجع − مدفوع، وموجب ⇒ المستحق للمندوب على المحل، متطابق بين الكشف والمساعد والأعمدة');
})().then(() => process.exit(0)).catch(e => { console.error('FAIL e211: ' + (e && e.message)); process.exit(1); });
