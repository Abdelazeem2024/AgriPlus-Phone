import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Bell, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  ANNOUNCE_MIN_INTERVAL_MS, markAnnouncementsRead, readAnnouncementIds,
  refreshAnnouncements, type Announcement
} from '../lib/announcements';
import {
  UPDATE_MANIFEST_CHANGED_EVENT, bellSeenVersionCode, currentVersionCode,
  lastKnownManifest, markBellSeenVersionCode, wasDismissed, wasNotified, wasSnoozed
} from '../lib/appUpdate';
import { lowStockProducts, negativeStockLabel } from '../lib/stockValue';
import { useApp } from '../store/AppContext';

const SOUNDED_KEY = 'agriplus-notification-sounded-v1';
let sharedAudioContext: any = null;
async function playNotificationSound(): Promise<boolean> {
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return false;
    if (!sharedAudioContext || sharedAudioContext.state === 'closed') sharedAudioContext = new Ctx();
    const ctx = sharedAudioContext;
    if (ctx.state !== 'running') await ctx.resume();
    if (ctx.state !== 'running') return false;
    const osc = ctx.createOscillator(); const gain = ctx.createGain();
    osc.frequency.value = 880; gain.gain.value = 0.08;
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + 0.25);
    return true;
  } catch { return false; }
}

/** جرس واحد: تحديث جديد + إعلانات الشركة + تنبيهات نقص المخزون. */
export default function NotificationBell() {
  const navigate = useNavigate();
  const { data } = useApp();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Announcement[]>([]);
  const [readIds, setReadIds] = useState<string[]>(() => readAnnouncementIds());
  const [manifest, setManifest] = useState(() => lastKnownManifest());
  const [seenUpdate, setSeenUpdate] = useState(bellSeenVersionCode);
  const [selected, setSelected] = useState<Announcement | null>(null);
  // U-18: صورة كاملة باللمس
  const [fullImage, setFullImage] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const updateAvailable = !!manifest && manifest.versionCode > currentVersionCode() && !wasDismissed(manifest.versionCode);
  const updateUnread = updateAvailable && !!manifest && manifest.versionCode > seenUpdate && !wasSnoozed(manifest.versionCode);
  const unread = items.filter(i => !readIds.includes(i.id)).length + (updateUnread ? 1 : 0);
  const lowStock = useMemo(() => lowStockProducts(data.products), [data.products]);
  const pendingSoundRef = useRef<string[]>([]);

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      refreshAnnouncements(true).then(list => { if (alive) setItems(list); }).catch(() => { /* صامت */ });
      if (alive) setManifest(lastKnownManifest());
    };
    refresh();
    const timer = setInterval(refresh, ANNOUNCE_MIN_INTERVAL_MS);
    (timer as any)?.unref?.();
    const catchUp = () => {
      refreshAnnouncements(false).then(list => { if (alive) setItems(list); }).catch(() => { /* صامت */ });
      if (alive) setManifest(lastKnownManifest());
    };
    const onVisible = () => { if (document.visibilityState === 'visible') catchUp(); };
    const onManifest = () => { if (alive) setManifest(lastKnownManifest()); };
    window.addEventListener('online', catchUp);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener(UPDATE_MANIFEST_CHANGED_EVENT, onManifest);
    return () => {
      alive = false; clearInterval(timer);
      window.removeEventListener('online', catchUp);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(UPDATE_MANIFEST_CHANGED_EVENT, onManifest);
    };
  }, []);

  useEffect(() => {
    if (open) { pendingSoundRef.current = []; return; }
    const fresh = items.filter(i => !readIds.includes(i.id)).map(i => 'a:' + i.id);
    // إشعار النظام الأصلي له صوت؛ جرس البرنامج بديل فقط لو لم يُعرض.
    if (updateUnread && manifest && !wasNotified(manifest.versionCode)) fresh.push('u:' + manifest.versionCode);
    if (!fresh.length) return;
    let sounded: string[] = [];
    try { sounded = JSON.parse(localStorage.getItem(SOUNDED_KEY) || '[]'); } catch { sounded = []; }
    const unheard = fresh.filter(id => !sounded.includes(id));
    if (!unheard.length) return;
    let cancelled = false;
    void playNotificationSound().then(heard => {
      if (cancelled) return;
      if (!heard) {
        // لا نستهلك الصوت الوحيد بصمت: ينتظر أول لمسة من صاحب المحل.
        pendingSoundRef.current = Array.from(new Set([...pendingSoundRef.current, ...unheard]));
        return;
      }
      try { localStorage.setItem(SOUNDED_KEY, JSON.stringify([...sounded, ...unheard].slice(-200))); } catch { /* */ }
    });
    return () => { cancelled = true; };
  }, [open, items, readIds, updateUnread, manifest?.versionCode]);

  useEffect(() => {
    const retry = () => {
      const pending = pendingSoundRef.current;
      if (!pending.length) return;
      pendingSoundRef.current = [];
      void playNotificationSound().then(heard => {
        if (!heard) { pendingSoundRef.current = Array.from(new Set([...pendingSoundRef.current, ...pending])); return; }
        let sounded: string[] = [];
        try { sounded = JSON.parse(localStorage.getItem(SOUNDED_KEY) || '[]'); } catch { sounded = []; }
        try { localStorage.setItem(SOUNDED_KEY, JSON.stringify([...sounded, ...pending].slice(-200))); } catch { /* */ }
      });
    };
    document.addEventListener('pointerdown', retry, true);
    return () => document.removeEventListener('pointerdown', retry, true);
  }, []);

  // وصول جديد والجرس مفتوح أمام صاحب المحل: مقروء فوراً، بلا عدد ولا صوت.
  useEffect(() => {
    if (!open) return;
    if (items.some(i => !readIds.includes(i.id))) {
      markAnnouncementsRead(items.map(i => i.id));
      setReadIds(readAnnouncementIds());
    }
    if (updateAvailable && manifest && manifest.versionCode > seenUpdate) {
      markBellSeenVersionCode(manifest.versionCode);
      setSeenUpdate(manifest.versionCode);
    }
  }, [open, items, readIds, updateAvailable, manifest?.versionCode, seenUpdate]);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (fullImage) setFullImage(null); else setSelected(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selected, fullImage]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (!next) return;
    if (items.length) {
      markAnnouncementsRead(items.map(i => i.id));
      setReadIds(readAnnouncementIds());
    }
    if (updateAvailable && manifest) {
      markBellSeenVersionCode(manifest.versionCode);
      setSeenUpdate(manifest.versionCode);
    }
    setManifest(lastKnownManifest());
  };

  const openAnnouncement = (item: Announcement) => {
    markAnnouncementsRead([item.id]);
    setReadIds(readAnnouncementIds());
    setSelected(item);
    setOpen(false);
  };

  return (
    <div className="relative" ref={boxRef}>
      <button type="button" data-testid="notification-bell" onClick={toggle} title="الإشعارات"
        className="relative p-2 rounded-xl text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
        <Bell className="w-5 h-5" />
        {unread > 0 && (
          <span data-testid="notification-unread-count" className="absolute -top-0.5 -left-0.5 min-w-5 h-5 px-1 rounded-full bg-red-600 text-white text-[11px] font-bold flex items-center justify-center">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute left-0 top-full mt-2 w-80 max-w-[85vw] bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl z-50 overflow-hidden">
          <p className="px-4 py-3 text-sm font-bold border-b border-slate-100 dark:border-slate-700">الإشعارات</p>
          <div className="max-h-96 overflow-y-auto">
            {updateAvailable && (
              <button type="button" data-testid="bell-update-item"
                onClick={() => { setOpen(false); navigate('/settings'); }}
                className="w-full text-right px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800 border-b border-slate-100 dark:border-slate-700">
                <span className="block text-sm font-bold">يوجد تحديث جديد للبرنامج</span>
                <span className="block text-xs text-slate-600 dark:text-slate-300 mt-0.5">الإصدار {manifest?.version || ''}</span>
              </button>
            )}
            {items.map(item => (
              <button type="button" key={item.id} data-testid="bell-announcement-item"
                onClick={() => openAnnouncement(item)}
                className="block w-full text-right px-4 py-3 border-b border-slate-100 dark:border-slate-700 last:border-b-0 hover:bg-slate-50 dark:hover:bg-slate-800">
                {item.imageUrl && (
                  <img src={item.imageUrl} alt={item.title} loading="lazy" referrerPolicy="no-referrer"
                    data-testid="announcement-list-image"
                    onClick={e => { e.stopPropagation(); setFullImage(item.imageUrl!); setOpen(false); }}
                    className="w-full rounded-xl mb-2 object-cover max-h-40 cursor-zoom-in" />
                )}
                <span className="block text-sm font-bold">{item.title}</span>
                {item.body && <span className="block text-xs text-slate-600 dark:text-slate-300 mt-1 whitespace-pre-wrap line-clamp-3">{item.body}</span>}
                {item.date && <span className="block text-[11px] text-slate-600 dark:text-slate-300 mt-1">{item.date}</span>}
              </button>
            ))}
            {lowStock.length > 0 && (
              <div data-testid="bell-low-stock" className="border-t border-amber-200 dark:border-amber-800">
                <p className="px-4 pt-3 pb-1 text-sm font-bold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  نقص المخزون ({lowStock.length})
                </p>
                {lowStock.slice(0, 20).map(p => (
                  <button type="button" key={p.id}
                    onClick={() => { setOpen(false); navigate('/products'); }}
                    className="w-full text-right px-4 py-2 flex items-center justify-between gap-3 text-sm hover:bg-amber-50 dark:hover:bg-slate-800">
                    <span className="font-medium truncate">{p.name}{negativeStockLabel(p.currentStock) ? ` — ${negativeStockLabel(p.currentStock)}` : ''}</span>
                    <span className="font-bold text-red-700 dark:text-red-300 shrink-0">{p.currentStock} {p.unit}</span>
                  </button>
                ))}
                {lowStock.length > 20 && <p className="px-4 py-2 text-xs text-slate-600 dark:text-slate-300">و{lowStock.length - 20} صنف آخر</p>}
              </div>
            )}
            {!updateAvailable && items.length === 0 && lowStock.length === 0 && (
              <p className="px-4 py-6 text-sm text-slate-600 dark:text-slate-300 text-center">لا إشعارات</p>
            )}
          </div>
        </div>
      )}
      {selected && (
        <div data-testid="announcement-detail" role="dialog" aria-modal="true" aria-label={selected.title}
          className="fixed inset-0 z-[90] bg-black/60 flex items-center justify-center p-4"
          onClick={() => setSelected(null)}>
          <article className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl bg-surface text-slate-900 dark:text-slate-100 shadow-2xl border border-slate-200 dark:border-slate-700"
            onClick={e => e.stopPropagation()}>
            {selected.imageUrl && (
              <button type="button" data-testid="announcement-detail-image"
                aria-label="فتح الصورة كاملة"
                onClick={() => setFullImage(selected.imageUrl!)}
                className="block w-full cursor-zoom-in">
                <img src={selected.imageUrl} alt={selected.title} referrerPolicy="no-referrer"
                  className="w-full max-h-[45vh] object-contain bg-slate-100 dark:bg-slate-800 rounded-t-3xl" />
              </button>
            )}
            <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300">إعلان</p>
                <h2 className="text-xl font-extrabold leading-8 mt-1">{selected.title}</h2>
                {selected.date && <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{selected.date}</p>}
              </div>
              <button type="button" aria-label="إغلاق الإعلان" onClick={() => setSelected(null)}
                className="shrink-0 p-2 rounded-xl bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            {selected.body && <p className="px-5 py-5 text-base leading-8 whitespace-pre-wrap">{selected.body}</p>}
            <div className="px-5 pb-5">
              <button type="button" onClick={() => setSelected(null)}
                className="w-full py-3 rounded-2xl bg-emerald-700 text-white font-bold">إغلاق</button>
            </div>
          </article>
        </div>
      )}
      {fullImage && (
        <div data-testid="announcement-full-image" role="dialog" aria-modal="true" aria-label="صورة الإعلان كاملة"
          className="fixed inset-0 z-[100] bg-black/95 flex items-center justify-center p-2"
          onClick={() => setFullImage(null)}>
          <img src={fullImage} alt="" referrerPolicy="no-referrer"
            className="max-w-full max-h-full object-contain" />
          <button type="button" aria-label="إغلاق الصورة" onClick={() => setFullImage(null)}
            className="absolute top-4 left-4 p-3 rounded-full bg-white/15 text-white">
            <X className="w-6 h-6" />
          </button>
        </div>
      )}
    </div>
  );
}
