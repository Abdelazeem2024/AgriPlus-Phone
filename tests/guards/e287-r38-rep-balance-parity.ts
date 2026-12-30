/**
 * E287 (R38 / قرار المالك): الهاتف والكمبيوتر يطلعوا **نفس رصيد المندوب**،
 * و«دفعة زيادة» بيان في الكشف مش حركة.
 *
 * معادلة الكمبيوتر (`accounting.ts:281`) = مستلم − مرتجع − مدفوع. الحارس ده
 * بيحسب المعادلة دي مستقلة ويقارنها بـ`repBalance` على مصفوفة حالات (بمدفوع
 * زيادة، بمرتجع، بأكتر من استلام ودفعة، وبتكلفة غير معروفة)، وبيتأكد إن
 * `overpaidGap` مابيتخصمش في الرصيد، وإن صف «دفعة زيادة» في الكشف بيظهر
 * بالمبلغ و«بيان» من غير ما يغيّر الرصيد.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { repBalance } from '../../src/lib/repBalance';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const now = '2026-12-14T00:00:00.000Z';
const money = (n: number) => Math.round(n * 100) / 100;

/** معادلة الكمبيوتر بالحرف: مستلم − مرتجع − مدفوع */
function desktopBalance(data: any, repId: string) {
  const receipts = (data.stockReceipts || []).filter((s: any) => s.representativeId === repId);
  const returns = (data.representativeReturns || []).filter((r: any) => r.representativeId === repId);
  const payments = (data.payments || []).filter((p: any) => p.representativeId === repId);
  const received = receipts.reduce((s: number, r: any) => s + (Number(r.totalValue) || 0), 0);
  const returned = returns.reduce((s: number, r: any) => s + (Number(r.totalValue) || 0), 0);
  const paid = payments.reduce((s: number, p: any) => s + (Number(p.amount) || 0), 0);
  return money(received - returned - paid);
}

const rep = (id: string) => ({ id, name: 'مندوب ' + id, phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now });

const scenarios: Array<{ name: string; data: any; repId: string }> = [
  {
    name: 'استلام ١٠٠ مدفوع ٨٠ + زيادة ٢٠ بيان',
    repId: 'rp1',
    data: {
      representatives: [rep('rp1')], products: [],
      stockReceipts: [{ id: 's1', representativeId: 'rp1', items: [], totalValue: 60, paidAmount: 80, overpaidGap: 20, date: '2026-12-10' }],
      payments: [{ id: 'pay1', receiptId: 's1', representativeId: 'rp1', amount: 80, date: '2026-12-10' }],
      representativeReturns: [], invoices: [], collections: [], returns: []
    }
  },
  {
    name: 'استلام ١٠٠ مدفوع ١٠٠ + زيادة ٤٠ بيان',
    repId: 'rp1',
    data: {
      representatives: [rep('rp1')], products: [],
      stockReceipts: [{ id: 's1', representativeId: 'rp1', items: [], totalValue: 60, paidAmount: 100, overpaidGap: 40, date: '2026-12-10' }],
      payments: [{ id: 'pay1', receiptId: 's1', representativeId: 'rp1', amount: 100, date: '2026-12-10' }],
      representativeReturns: [], invoices: [], collections: [], returns: []
    }
  },
  {
    name: 'استلامين + مرتجع + دفعتين + زيادة على واحد',
    repId: 'rp2',
    data: {
      representatives: [rep('rp1'), rep('rp2')], products: [],
      stockReceipts: [
        { id: 's1', representativeId: 'rp2', items: [], totalValue: 300, paidAmount: 120, date: '2026-12-01' },
        { id: 's2', representativeId: 'rp2', items: [], totalValue: 150, paidAmount: 150, overpaidGap: 30, date: '2026-12-05' },
        { id: 's3', representativeId: 'rp1', items: [], totalValue: 999, paidAmount: 0, date: '2026-12-05' }
      ],
      payments: [
        { id: 'p1', representativeId: 'rp2', amount: 120, date: '2026-12-01' },
        { id: 'p2', representativeId: 'rp2', amount: 150, date: '2026-12-05' }
      ],
      representativeReturns: [{ id: 'r1', representativeId: 'rp2', items: [], totalValue: 70, date: '2026-12-07' }],
      invoices: [], collections: [], returns: []
    }
  },
  {
    name: 'استلام بتكلفة غير معروفة (١٠ وحدات) مدفوع صفر',
    repId: 'rp1',
    data: {
      representatives: [rep('rp1')], products: [],
      stockReceipts: [{ id: 's1', representativeId: 'rp1', items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 0 }], totalValue: 0, paidAmount: 0, costUnknownQty: 10, date: '2026-12-01' }],
      payments: [], representativeReturns: [], invoices: [], collections: [], returns: []
    }
  }
];

for (const sc of scenarios) {
  const mine = repBalance(sc.data, sc.repId).balance;
  const theirs = desktopBalance(sc.data, sc.repId);
  assert.strictEqual(mine, theirs,
    `«${sc.name}»: الهاتف ${mine} والكمبيوتر ${theirs} — لازم نفس الرقم (مستلم − مرتجع − مدفوع)`);
}

// المصدر: الرصيد مابيخصمش overpaid، والزيادة لسه بترجع للعرض
{
  const src = fs.readFileSync(path.join(root, 'src/lib/repBalance.ts'), 'utf8');
  assert.ok(/balance: Math\.round\(\(openingBalance \+ openingValue \+ receivedValue - returnedValue - paid\) \* 100\) \/ 100/.test(src),
    'معادلة الرصيد في repBalance = افتتاحي صريح + أول مدة تحت المندوب + مستلم − مرتجع − مدفوع بلا overpaid (F-09/BigSim)');
  assert.ok(/overpaid,/.test(src), 'والزيادة لسه بترجع في نتيجة الدالة (للعرض في الكشف)');
}

// الكشف: صف «دفعة زيادة» بيان — بالمبلغ، وبلا أثر على الرصيد
{
  const src = fs.readFileSync(path.join(root, 'src/pages/RepresentativeStatement.tsx'), 'utf8');
  assert.ok(/type: 'دفعة زيادة'/.test(src), 'الكشف فيه صف «دفعة زيادة»');
  const idx = src.indexOf("type: 'دفعة زيادة'");
  const block = src.slice(idx, idx + 700);
  assert.ok(/debit: 0/.test(block) && /credit: 0/.test(block), 'الصف مش حركة مالية (debit 0 و credit 0)');
  assert.ok(/infoAmount: gap/.test(block), 'والمبلغ متسجَّل كبيان (infoAmount)');
  assert.ok(/\(بيان\)/.test(src), 'والشاشة بتكتب جنبه «(بيان)»');
}
console.log('PASS E287: رصيد المندوب في الهاتف = معادلة الكمبيوتر (مستلم − مرتجع − مدفوع) في كل الحالات، ودفعة الزيادة بيان في الكشف');
