/**
 * U-19: مساعد نسخ واحد لكل المواضع — نجاح فعلي فقط.
 * قبل كده: مواضع بتنادي clipboard.writeText بلا await/catch (فشل صامت
 * ووعد نجاح كاذب)، وموضع بيعلن «اتنسخ» حتى لو الطريقين فشلوا.
 * هنا: بنجرّب Clipboard API ونستناها، ولو فشلت بنجرّب execCommand
 * وبنقرأ نتيجته الحقيقية (true/false). مفيش نجاح إلا بواحد منهم.
 */
export interface CopyResult {
  ok: boolean;
  method?: 'clipboard' | 'execCommand';
}

export interface CopyDeps {
  clipboard?: { writeText(text: string): Promise<void> } | null;
  document?: Document | null;
}

export async function copyText(text: string, deps: CopyDeps = {}): Promise<CopyResult> {
  const value = String(text ?? '');
  if (!value) return { ok: false };
  const clipboard = deps.clipboard !== undefined
    ? deps.clipboard
    : (typeof navigator !== 'undefined' ? (navigator as any).clipboard : null);
  if (clipboard?.writeText) {
    try {
      await clipboard.writeText(value);
      return { ok: true, method: 'clipboard' };
    } catch { /* نجرّب الطريق التاني قبل ما نعلن الفشل */ }
  }
  const doc = deps.document !== undefined
    ? deps.document
    : (typeof document !== 'undefined' ? document : null);
  if (doc?.body && typeof doc.execCommand === 'function') {
    const el = doc.createElement('textarea');
    el.value = value;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    doc.body.appendChild(el);
    try {
      el.select();
      el.setSelectionRange?.(0, value.length);
      const ok = doc.execCommand('copy');
      return ok ? { ok: true, method: 'execCommand' } : { ok: false };
    } catch {
      return { ok: false };
    } finally {
      el.remove();
    }
  }
  return { ok: false };
}

export const COPY_FAILED_MESSAGE = 'تعذّر النسخ — انسخ النص يدويًا بتحديده.';
