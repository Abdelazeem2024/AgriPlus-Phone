import { Moon, Sun, Plus, Menu, ArrowRight } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { useNavigate, useLocation } from 'react-router-dom';
import GlobalSearch from './GlobalSearch';
import NotificationBell from './NotificationBell';

interface TopBarProps {
  onOpenMobileNav: () => void;
}

export default function TopBar({ onOpenMobileNav }: TopBarProps) {
  const { darkMode, toggleDarkMode, trialDaysLeft, data } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const isHome = location.pathname === '/';

  return (
    <header className="h-16 bg-surface border-b border-slate-200 dark:border-slate-700 flex items-center justify-between px-3 sm:px-6 shrink-0 gap-2">
      <div className="flex items-center gap-1 shrink-0">
        {!isHome && (
          <button
            onClick={() => navigate(-1)}
            title="رجوع للصفحة السابقة"
            className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <ArrowRight className="w-5 h-5" />
          </button>
        )}
        <button
          onClick={onOpenMobileNav}
          className="md:hidden p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <Menu className="w-5 h-5" />
        </button>
      </div>

      <div className="flex items-center gap-4 flex-1 max-w-xl min-w-0">
        <GlobalSearch />
      </div>

      <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
        {/* B3/M-057 + قائمة المالك: أثناء التجربة licenseValid=true أصلاً،
            فالشارة القديمة ما كانتش بتظهر أبداً وكانت مخفية على الموبايل.
            دلوقتي: «متبقي X يوم تجريبي» أعلى الشاشة وظاهرة على الموبايل. */}
        {!data.license?.activated && trialDaysLeft > 0 && (
          <span data-testid="trial-days-left" className="inline text-xs bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200 px-2 sm:px-3 py-1 rounded-full font-medium whitespace-nowrap">
            متبقي {trialDaysLeft} يوم تجريبي
          </span>
        )}

        <button
          onClick={() => navigate('/invoices/new')}
          className="flex items-center gap-2 bg-secondary hover:bg-emerald-600 text-white px-3 sm:px-4 py-2 rounded-xl text-sm font-medium transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span className="hidden sm:inline">فاتورة جديدة</span>
        </button>

        <NotificationBell />

        <button
          onClick={toggleDarkMode}
          className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          {darkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
        </button>

      </div>
    </header>
  );
}
