import React from 'react';
import { Home, Compass, Library, Users, PenTool } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import type { AppView } from '../../types';
import type { TranslationKey } from '../../utils/i18n';

const MOBILE_TABS: { id: AppView; key: TranslationKey; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'home', key: 'navHome', icon: Home },
  { id: 'discover', key: 'navDiscover', icon: Compass },
  { id: 'library', key: 'navLibrary', icon: Library },
  { id: 'community', key: 'navCommunity', icon: Users },
  { id: 'studio', key: 'navWrite', icon: PenTool },
];

export const MobileNav: React.FC = () => {
  const { view, navigate, tr } = useApp();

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
              <span className="text-[11px] leading-none whitespace-nowrap">{tr(tab.key)}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
