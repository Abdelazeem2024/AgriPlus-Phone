/**
 * M-077: الشعار يتحول PNG وقت الرفع نفسه، فالمعاينة تطابق PDF وHTML.
 * صيغة مش مدعومة = رسالة قصيرة، مش تجاهل صامت.
 */
export const LOGO_SUPPORTED_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml'] as const;
export const LOGO_FORMAT_MESSAGE = 'الصيغة دي مش مدعومة — اختر صورة PNG أو JPG';

export function isSupportedLogoMime(mime: unknown): boolean {
  return (LOGO_SUPPORTED_MIMES as readonly string[]).includes(String(mime || '').toLowerCase());
}

/** يحول data URL لأي صيغة مدعومة إلى PNG (أقصى ٥١٢px). يرمي عند الفشل. */
export async function convertLogoToPng(dataUrl: string): Promise<string> {
  if (/^data:image\/png;base64,/i.test(dataUrl)) return dataUrl;
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(LOGO_FORMAT_MESSAGE));
    img.src = dataUrl;
  });
  const scale = Math.min(1, 512 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const w = Math.max(1, Math.round((img.naturalWidth || 512) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || 512) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(LOGO_FORMAT_MESSAGE);
  ctx.drawImage(img, 0, 0, w, h);
  const out = canvas.toDataURL('image/png');
  if (!/^data:image\/png;base64,/i.test(out)) throw new Error(LOGO_FORMAT_MESSAGE);
  return out;
}
