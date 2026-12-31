/**
 * E1029 (بند 12): نسخة داخلية كبيرة في localStorage على أجزاء.
 * ============================================================
 * نسخة الأمان وما قبل التحديث كانتا بتتكتبا نصًا كاملًا واحدًا
 * (706 ألف حرف مقاسة) في setItem واحدة وملف واحد. الملفات بقت
 * write+append بالأجزاء، والتخزين المحلي ما عندوش append: القيمة
 * الكبيرة بتتقطع مفاتيح أجزاء ≤256 ألف حرف والمفتاح الأصلي شايل
 * بيانًا صغيرًا بعدد الأجزاء والحجم الكلي. الأجزاء بتتكتب الأول
 * والبيان آخر حاجة، ففشل في النص ما يسيبش بيانًا يشاور على نسخة
 * ناقصة، والتنظيف بيمسح الأجزاء اليتيمة. النسخ الصغيرة بتفضل
 * خامًا زي ما هي (توافق الاسترجاع والحراس القدام).
 */
export const CHUNKED_LOCAL_MANIFEST_PREFIX = 'AGRI-PARTS1:';
export const LOCAL_PART_MAX_CHARS = 262144;

export interface ChunkedLocalIo {
  setItem: (key: string, value: string) => void;
  getItem: (key: string) => string | null;
  removeItem: (key: string) => void;
  keys?: () => string[];
}

export function chunkKey(key: string, index: number): string {
  return `${key}#p${index}`;
}
export function isChunkKey(key: string): boolean {
  return /#p\d+$/.test(String(key || ''));
}
export function parseChunkManifest(raw: unknown): { count: number; total: number } | null {
  if (typeof raw !== 'string' || !raw.startsWith(CHUNKED_LOCAL_MANIFEST_PREFIX)) return null;
  const [, count, total] = raw.split(':');
  const c = Number(count); const t = Number(total);
  if (!Number.isInteger(c) || c <= 0 || !Number.isInteger(t) || t < 0) return null;
  return { count: c, total: t };
}

/** تقطيع دفاعي: أي جزء أطول من الحد يتقسم بلا كسر زوج بديل */
export function boundParts(parts: string[], maxChars = LOCAL_PART_MAX_CHARS): string[] {
  // دمج الأجزاء الصغيرة لحد الحد وتقطيع الكبيرة: نسخة صغيرة كتابة
  // واحدة خامًا زي زمان، وكبيرة أجزاء كلها تحت الحد.
  const out: string[] = [];
  let current = '';
  const flush = () => { if (current) { out.push(current); current = ''; } };
  for (const part of parts) {
    if (!part) continue;
    let i = 0;
    while (i < part.length) {
      const room = maxChars - current.length;
      let take = Math.min(room, part.length - i);
      if (i + take < part.length) {
        const code = part.charCodeAt(i + take - 1);
        if (code >= 0xd800 && code <= 0xdbff) take -= 1;
      }
      if (take <= 0) { flush(); continue; }
      current += part.slice(i, i + take);
      i += take;
      if (current.length >= maxChars) flush();
    }
  }
  flush();
  return out.length ? out : [''];
}

export function writeChunkedLocal(io: ChunkedLocalIo, key: string, parts: string[]): void {
  const bounded = boundParts(parts);
  const total = bounded.reduce((a, x) => a + x.length, 0);
  if (bounded.length <= 1) {
    io.setItem(key, bounded[0] ?? '');
    return;
  }
  try {
    bounded.forEach((part, i) => io.setItem(chunkKey(key, i), part));
    io.setItem(key, `${CHUNKED_LOCAL_MANIFEST_PREFIX}${bounded.length}:${total}`);
  } catch (e) {
    // لا بيان بلا أجزاء كاملة ولا أجزاء يتيمة بلا بيان
    try { io.removeItem(key); } catch { /* ignore */ }
    bounded.forEach((_, i) => { try { io.removeItem(chunkKey(key, i)); } catch { /* ignore */ } });
    throw e;
  }
}

export function readChunkedLocalParts(io: ChunkedLocalIo, key: string): string[] | null {
  const raw = io.getItem(key);
  if (raw == null) return null;
  const manifest = parseChunkManifest(raw);
  if (!manifest) return [raw];
  const parts: string[] = [];
  for (let i = 0; i < manifest.count; i++) {
    const part = io.getItem(chunkKey(key, i));
    if (part == null) return null;
    parts.push(part);
  }
  if (parts.reduce((a, x) => a + x.length, 0) !== manifest.total) return null;
  return parts;
}

export function readChunkedLocal(io: ChunkedLocalIo, key: string): string | null {
  const parts = readChunkedLocalParts(io, key);
  return parts ? parts.join('') : null;
}

export function chunkedLocalBytes(io: ChunkedLocalIo, key: string): number {
  const raw = io.getItem(key);
  if (raw == null) return 0;
  const manifest = parseChunkManifest(raw);
  return manifest ? manifest.total : raw.length;
}

export function deleteChunkedLocal(io: ChunkedLocalIo, key: string): void {
  const manifest = parseChunkManifest(io.getItem(key));
  if (manifest) {
    for (let i = 0; i < manifest.count; i++) {
      try { io.removeItem(chunkKey(key, i)); } catch { /* ignore */ }
    }
  } else if (io.keys) {
    // بيان ضاع وأجزاء يتيمة باقية: تتمسح بالبادئة
    for (const k of io.keys()) {
      if (k.startsWith(key + '#p')) {
        try { io.removeItem(k); } catch { /* ignore */ }
      }
    }
  }
  io.removeItem(key);
}
