/** بحث الصنف من أول حرف — مطابقة عربية متسامحة وترتيب البداية أولاً. */
import type { Product } from '../types';
import { normalizeSearchText as normalizeArabic, matchesSearch } from './searchNormalize';

export function searchProducts(products: Product[], query: string, limit = 8): Product[] {
  const q = normalizeArabic(query || '');
  if (!q) return [];
  const scored: { p: Product; score: number }[] = [];
  for (const p of products) {
    if ((p as any).active === false) continue;
    const name = normalizeArabic(p.name || '');
    const company = normalizeArabic(p.company || '');
    let score = -1;
    if (name.startsWith(q)) score = 3;
    else if (name.split(' ').some(w => w.startsWith(q))) score = 2;
    else if (matchesSearch(query, p.name, p.tradeName, p.company)) score = 1;
    if (score >= 0) scored.push({ p, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name, 'ar'))
    .slice(0, limit)
    .map(x => x.p);
}
