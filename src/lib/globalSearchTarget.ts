/**
 * U-17: البحث العام يوصل للسجل نفسه، مش لقائمة كلها.
 * عميل/مندوب = كشف حسابه، صنف/فاتورة = القائمة مركّزة ومظللة على السجل.
 */
export type GlobalSearchKind = 'customer' | 'product' | 'representative' | 'invoice';

export function globalSearchTarget(kind: GlobalSearchKind, id: string): string {
  const safe = encodeURIComponent(String(id || ''));
  switch (kind) {
    case 'customer': return `/customers/${safe}/statement`;
    case 'representative': return `/representatives/${safe}/statement`;
    case 'product': return `/products?focus=${safe}`;
    case 'invoice': return `/invoices?focus=${safe}`;
  }
}

/** معرّف التركيز من رابط القائمة */
export function focusIdFromSearch(search: string): string {
  try { return new URLSearchParams(search || '').get('focus') || ''; } catch { return ''; }
}
