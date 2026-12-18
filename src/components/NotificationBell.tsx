import { useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  markAnnouncementsRead, readAnnouncementIds,
  refreshAnnouncements, type Announcement
} from '../lib/announcements';
import { currentVersionCode, lastKnownManifest, wasDismissed } from '../lib/appUpdate';

const SOUNDED_KEY = 'agriplus-notification-sounded-v1';
function playNotificationSound() {
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator(); const gain = ctx.createGain();
    osc.frequency.value = 880; gain.gain.value = 0.08;
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + 0.25);
    setTimeout(() => { try { ctx.close(); } catch { /* */ } }, 400);
  } catch { /* صامت */ }
}

/** جرس واحد: إشعار التحديث التلقائي + إعلانات الشركة لصاحب المحل. */
export default function NotificationBell() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  // B3/M-062: مفيش عرض من كاش بلا إعادة تحقق توقيع — البداية فاضية
  // وrefreshAnnouncements بيرجع كاش متحقَّق أو جلب موقّع بس.
  const [items, setItems] = useState<Announcement[]>([]);
  const [readIds, setReadIds] = useState<string[]>(() => readAnnouncementIds());
  const boxRef = useRef<HTMLDivElement>(null);

  const manifest = lastKnownManifest();
  const updateAvailable = !!manifest
    && manifest.versionCode > currentVersionCode()
    && !wasDismissed(manifest.versionCode);
  const unread = items.filter(i => !readIds.includes(i.id)).length + (updateAvailable ? 1 : 0);

  useEffect(() => {
    let alive = true;
    refreshAnnouncements().then(list => { if (alive) setItems(list); }).catch(() => { /* صامت */ });
    return () => { alive = false; };
  }, []);

  // صوت إشعار مرة واحدة لكل إعلان/تحديث جديد، لا يتكرر مع كل فتح.
  useEffect(() => {
    const fresh = items.filter(i => !readIds.includes(i.id)).map(i => 'a:' + i.id);
    if (updateAvailable && manifest) fresh.push('u:' + manifest.versionCode);
    if (!fresh.length) return;
    let sounded: string[] = [];
    try { sounded = JSON.parse(localStorage.getItem(SOUNDED_KEY) || '[]'); } catch { sounded = []; }
    const unheard = fresh.filter(id => !sounded.includes(id));
    if (!unheard.length) return;
    playNotificationSound();
    try { localStorage.setItem(SOUNDED_KEY, JSON.stringify([...sounded, ...unheard].slice(-200))); } catch { /* */ }
  }, [items, readIds, updateAvailable, manifest?.versionCode]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open ]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && items.length) {
      markAnnouncementsRead(items.map(i => i.id));
      setReadIds(readAnnouncementIds());
    }
  };

  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        data-testid="notification-bell"
        onClick={toggle}
        title="الإشعارات"
        className="relative p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
      >
        <Bell className="w-5 h-5" />
        {unread > 0 && (
          <span className="absolute -top-0.5 -left-0.5 min-w-5 h-5 px-1 rounded-full bg-red-500 text-white text-[11px] font-bold flex items-center justify-center">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute left-0 top-full mt-2 w-80 max-w-[85vw] bg-surface border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl z-50 overflow-hidden">
          <p className="px-4 py-3 text-sm font-bold border-b border-slate-100 dark:border-slate-700">الإشعارات</p>
          <div className="max-h-96 overflow-y-auto">
            {updateAvailable && (
              <button
                type="button"
                data-testid="bell-update-item"
                onClick={() => { setOpen(false); navigate('/settings'); }}
                className="w-full text-right px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800 border-b border-slate-100 dark:border-slate-700"
              >
                <span className="block text-sm font-bold">يوجد تحديث جديد للبرنامج</span>
                <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  الإصدار {manifest?.version || ''}
                </span>
              </button>
            )}
            {items.map(item => (
              <div key={item.id} className="px-4 py-3 border-b border-slate-100 dark:border-slate-700 last:border-b-0">
                {item.imageUrl && (
                  <img src={item.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer"
                    className="w-full rounded-xl mb-2 object-cover max-h-40" />
                )}
                <p className="text-sm font-bold">{item.title}</p>
                {item.body && <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 whitespace-pre-wrap">{item.body}</p>}
                {item.date && <p className="text-[11px] text-slate-400 mt-1">{item.date}</p>}
              </div>
            ))}
            {!updateAvailable && items.length === 0 && (
              <p className="px-4 py-6 text-sm text-slate-500 dark:text-slate-400 text-center">لا إشعارات</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
