import React from 'react';
import { Home, Compass, Library, Users, PenTool } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import type { AppView } from '../../types';

const MOBILE_TABS: { id: AppView; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'home', label: 'হোম', icon: Home },
  { id: 'discover', label: 'খুঁজুন', icon: Compass },
  { id: 'library', label: 'লাইব্রেরি', icon: Library },
  { id: 'community', label: 'কমিউনিটি', icon: Users },
  { id: 'studio', label: 'লিখুন', icon: PenTool },
];

export const MobileNav: React.FC = () => {
  const { view, navigate } = useApp();

  return (
    <nav
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-15 border-t border-[var(--gg-line)] bg-[var(--gg-surface)]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
      aria-label="Mobile navigation"
    >
      <div className="grid grid-cols-5 h-full">
        {MOBILE_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = view === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => navigate(tab.id)}
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
                active ? 'text-[var(--gg-brand)] font-semibold' : 'text-[var(--gg-muted)]'
              }`}
              aria-current={active ? 'page' : undefined}
            >
              <Icon className="w-5 h-5" aria-hidden="true" />
              <span className="text-[11px] leading-none whitespace-nowrap">{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
