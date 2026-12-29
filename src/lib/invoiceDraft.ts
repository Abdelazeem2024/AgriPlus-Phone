/**
 * U-10/U-11/U-16/U-25: مسودة فاتورة بيع دائمة مشفّرة.
 * نفس requestId بيتحفظ مع المسودة، فإعادة الفتح/القفل/انتهاء الترخيص
 * ما يعملش فاتورة تانية بنفس الشغل. المسح عند الحفظ الناجح أو إلغاء
 * مؤكد بس — الخروج العادي بيخلي المسودة ترجع ببانر.
 * التشفير: Android Keystore لو متاح (atRestCrypto)، وإلا AES-GCM
 * بمفتاح جهاز محلي منفصل. النص الصريح ما بيتكتبش أبداً: لو مفيش
 * تشفير متاح الحفظ بيرجع false بدل كتابة صريحة.
 */
import { encryptTextAtRest, decryptTextAtRest, isEncryptedEnvelope } from './atRestCrypto';
import type { InvoiceItem } from '../types';

export const INVOICE_DRAFT_KEY = 'agri-plus-invoice-draft-v1';
const DRAFT_KEY_KEY = 'agri-plus-invoice-draft-key-v1';
const FALLBACK_PREFIX = 'AGRIDRAFT1.';

export interface InvoiceDraft {
  v: 1;
  requestId: string;
  savedAt: string;
  customerId: string;
  customerName: string;
  customerSearch: string;
  date: string;
  discount: number;
  paidNow: number;
  paidDate: string;
  notes: string;
  items: InvoiceItem[];
  productSearch: string;
  selectedProductId: string;
  qty: number;
  unitPrice: number;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const store = (): Store | null => {
  try { return (globalThis as any).localStorage || null; } catch { return null; }
};
const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const str = (v: unknown, max = 2000): string =>
  typeof v === 'string' ? v.slice(0, max) : '';

export function sanitizeInvoiceDraft(raw: unknown): InvoiceDraft | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const d = raw as any;
  if (d.v !== 1 || typeof d.requestId !== 'string' || !d.requestId) return null;
  const items: InvoiceItem[] = [];
  for (const it of Array.isArray(d.items) ? d.items : []) {
    const quantity = num(it?.quantity);
    const unitPrice = num(it?.unitPrice);
    if (!it?.productId || !quantity || !unitPrice) continue;
    items.push({
      productId: String(it.productId),
      productName: str(it.productName, 300),
      quantity,
      unitPrice,
      total: Math.round(quantity * unitPrice * 100) / 100
    } as InvoiceItem);
  }
  return {
    v: 1,
    requestId: d.requestId,
    savedAt: str(d.savedAt, 40),
    customerId: str(d.customerId, 200),
    customerName: str(d.customerName, 300),
    customerSearch: str(d.customerSearch, 300),
    date: str(d.date, 20),
    discount: num(d.discount),
    paidNow: num(d.paidNow),
    paidDate: str(d.paidDate, 20),
    notes: str(d.notes),
    items,
    productSearch: str(d.productSearch, 300),
    selectedProductId: str(d.selectedProductId, 200),
    qty: num(d.qty) || 1,
    unitPrice: num(d.unitPrice)
  };
}

/** مسودة تستاهل الحفظ/الرجوع — نموذج فاضي ما بيتخزنش */
export function invoiceDraftMeaningful(d: Partial<InvoiceDraft> | null | undefined): boolean {
  if (!d) return false;
  return (d.items?.length || 0) > 0 || !!d.customerId || num(d.paidNow) > 0
    || num(d.discount) > 0 || !!String(d.notes || '').trim() || !!d.selectedProductId;
}

/** U-11: تأكيد الرجوع عند سطور غير محفوظة بس */
export function hasUnsavedInvoiceLines(d: Partial<InvoiceDraft> | null | undefined): boolean {
  return (d?.items?.length || 0) > 0;
}

const b64 = (bytes: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string): Uint8Array =>
  Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function fallbackKey(s: Store): Promise<CryptoKey | null> {
  const subtle = (globalThis as any).crypto?.subtle;
  if (!subtle) return null;
  try {
    let raw = s.getItem(DRAFT_KEY_KEY);
    if (!raw) {
      const bytes = new Uint8Array(32);
      (globalThis as any).crypto.getRandomValues(bytes);
      raw = b64(bytes);
      s.setItem(DRAFT_KEY_KEY, raw);
    }
    return await subtle.importKey('raw', unb64(raw), 'AES-GCM', false, ['encrypt', 'decrypt']);
  } catch { return null; }
}

async function encryptDraft(plain: string, s: Store): Promise<string | null> {
  const sealed = await encryptTextAtRest(plain).catch(() => null);
  if (sealed) return sealed;
  const key = await fallbackKey(s);
  if (!key) return null;
  try {
    const iv = new Uint8Array(12);
    (globalThis as any).crypto.getRandomValues(iv);
    const ct = await (globalThis as any).crypto.subtle.encrypt(
      { name: 'AES-GCM', iv }, key, new TextEncoder().encode(plain));
    return FALLBACK_PREFIX + b64(iv) + '.' + b64(new Uint8Array(ct));
  } catch { return null; }
}

async function decryptDraft(stored: string, s: Store): Promise<string | null> {
  if (isEncryptedEnvelope(stored)) return decryptTextAtRest(stored).catch(() => null);
  if (!stored.startsWith(FALLBACK_PREFIX)) return null; // صريح/غريب ما يتقراش
  const key = await fallbackKey(s);
  if (!key) return null;
  try {
    const [, ivB64, ctB64] = stored.split('.');
    const pt = await (globalThis as any).crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: unb64(ivB64) }, key, unb64(ctB64));
    return new TextDecoder().decode(pt);
  } catch { return null; }
}

let saveChain: Promise<unknown> = Promise.resolve();

export function saveInvoiceDraft(draft: InvoiceDraft): Promise<boolean> {
  const run = async (): Promise<boolean> => {
    const s = store();
    if (!s) return false;
    const clean = sanitizeInvoiceDraft({ ...draft, savedAt: new Date().toISOString() });
    if (!clean || !invoiceDraftMeaningful(clean)) {
      try { s.removeItem(INVOICE_DRAFT_KEY); } catch { /* */ }
      return true;
    }
    const sealed = await encryptDraft(JSON.stringify(clean), s);
    if (!sealed) return false;
    try { s.setItem(INVOICE_DRAFT_KEY, sealed); return true; } catch { return false; }
  };
  saveChain = saveChain.then(run, run);
  return saveChain as Promise<boolean>;
}

export async function loadInvoiceDraft(): Promise<InvoiceDraft | null> {
  await saveChain.catch(() => {});
  const s = store();
  if (!s) return null;
  let stored: string | null = null;
  try { stored = s.getItem(INVOICE_DRAFT_KEY); } catch { return null; }
  if (!stored) return null;
  const plain = await decryptDraft(stored, s);
  if (!plain) return null;
  try {
    const draft = sanitizeInvoiceDraft(JSON.parse(plain));
    return draft && invoiceDraftMeaningful(draft) ? draft : null;
  } catch { return null; }
}

export function clearInvoiceDraft(): void {
  try { store()?.removeItem(INVOICE_DRAFT_KEY); } catch { /* */ }
}
