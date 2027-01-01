import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { PlanChip } from './plan-chip';
import { NavLink } from 'react-router';
import { useTranslation } from 'react-i18next';
import { NAV_GROUPS } from '@/core/navigation/nav-config';
import { useNavHighlight } from '@/core/navigation/nav-highlight';
import { usePermissions } from '@/core/permissions/PermissionsProvider';
import { preferencesStore } from '@/core/preferences/preferences-store';
import { cn } from '@/utils/cn';
import logo from '@/assets/cero-health-app-128.png';

interface SidebarNavProps {
  /** Mode icônes seules (rail tablette ou menu réduit). */
  collapsed?: boolean;
  onNavigate?: () => void;
}

/** Liste de navigation filtrée par permissions (confort d'interface ; l'API revérifie). */
export function SidebarNav({ collapsed = false, onNavigate }: SidebarNavProps) {
  const { t } = useTranslation();
  const { can } = usePermissions();
  const highlighted = useNavHighlight();
  const navRef = useRef<HTMLElement>(null);
  // L'entrée mise en évidence (recherche dans le menu) est amenée dans la zone visible du menu.
  useEffect(() => {
    if (highlighted) navRef.current?.querySelector(`[data-nav-id="${highlighted}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [highlighted]);
  return (
    <nav ref={navRef} aria-label={t('nav.main')} className="scroll-nav relative flex-1 overflow-y-auto px-2 py-3">
      {NAV_GROUPS.map((group) => {
        const items = group.items.filter((item) => can(item.permission));
        if (items.length === 0) return null;
        return (
          <div key={group.id} className="mb-4">
            <h2
              className={cn(
                'truncate px-2.5 pb-1 text-xs font-medium uppercase tracking-wide text-nav-muted',
                collapsed && 'sr-only',
              )}
            >
              {t(group.labelKey)}
            </h2>
            <ul className="space-y-0.5">
              {items.map((item) => {
                const Icon = item.icon;
                const label = t(item.labelKey);
                return (
                  <li key={item.id}>
                    <NavLink
                      to={item.path}
                      data-nav-id={item.id}
                      end={item.path === '/'}
                      onClick={onNavigate}
                      title={label}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-nav-foreground transition-colors hover:bg-nav-active',
                          isActive && 'bg-nav-active font-medium',
                          highlighted === item.id && 'bg-nav-active ring-2 ring-primary',
                          collapsed && 'justify-center',
                        )
                      }
                    >
                      <Icon aria-hidden className="size-5 shrink-0" />
                      <span className={cn('min-w-0 flex-1 truncate', collapsed && 'sr-only')}>{label}</span>
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

/** Barre latérale fixe : rail sur tablette (md), complète et réductible sur ordinateur (lg). */
export function Sidebar({ collapsed }: { collapsed: boolean }) {
  const { t } = useTranslation();
  const toggleLabel = collapsed ? t('nav.expand') : t('nav.collapse');
  return (
    <aside
      className={cn(
        'no-print hidden shrink-0 flex-col border-e border-nav-border bg-nav text-nav-foreground md:flex',
        'md:w-[var(--sidebar-w-rail)]',
        collapsed ? 'lg:w-[var(--sidebar-w-rail)]' : 'lg:w-[var(--sidebar-w)]',
      )}
    >
      <div
        className={cn(
          'flex h-[var(--header-h)] items-center gap-2.5 border-b border-nav-border font-semibold',
          collapsed ? 'justify-center px-2' : 'justify-center px-2 lg:justify-start lg:px-[1.125rem]',
        )}
      >
        <img src={logo} alt="" aria-hidden width={32} height={32} className="size-8 shrink-0" />
        {collapsed ? (
          <span className="hidden lg:inline sr-only">{t('app.name')}</span>
        ) : (
          <span className="hidden truncate lg:inline">{t('app.name')}</span>
        )}
      </div>
      {/* Rail (icônes) sur tablette, menu complet ou réduit sur ordinateur. */}
      <div className="flex min-h-0 flex-1 flex-col lg:hidden">
        <SidebarNav collapsed />
      </div>
      <div className="hidden min-h-0 flex-1 flex-col lg:flex">
        <SidebarNav collapsed={collapsed} />
      </div>
      <div className={cn('hidden items-center gap-2 border-t border-nav-border p-3 lg:flex', collapsed && 'justify-center')}>
        {!collapsed && <PlanChip />}
      <button
        type="button"
        onClick={() => preferencesStore.set({ sidebarCollapsed: !collapsed })}
        aria-label={toggleLabel}
        title={toggleLabel}
        className={cn('flex shrink-0 items-center justify-center text-nav-muted hover:text-nav-foreground', !collapsed && 'ms-auto')}
      >
        {collapsed ? (
          <PanelLeftOpen aria-hidden className="size-5" />
        ) : (
          <PanelLeftClose aria-hidden className="size-5" />
        )}
      </button>
      </div>
    </aside>
  );
}
