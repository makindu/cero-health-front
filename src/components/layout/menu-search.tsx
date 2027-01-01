import { CornerDownLeft, Search } from 'lucide-react';
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Input } from '@/components/forms/controls';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { highlightRanges, searchMenu, type MenuEntry } from '@/core/navigation/menu-search';
import { highlightNav } from '@/core/navigation/nav-highlight';
import { NAV_GROUPS, type NavItem } from '@/core/navigation/nav-config';
import { usePermissions } from '@/core/permissions/PermissionsProvider';
import { cn } from '@/utils/cn';

interface Entry extends MenuEntry { icon: NavItem['icon'] }

const isMac = (): boolean => typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);

/** Le nom avec les parties trouvées en évidence. */
function Marked({ text, query }: { text: string; query: string }) {
  const ranges = highlightRanges(text, query);
  if (ranges.length === 0) return <>{text}</>;
  const parts: ReactNode[] = [];
  let at = 0;
  ranges.forEach(([a, b], i) => {
    if (a > at) parts.push(text.slice(at, a));
    parts.push(<mark key={i} className="rounded-sm bg-primary-soft px-0.5 font-semibold text-primary-ink">{text.slice(a, b)}</mark>);
    at = b;
  });
  if (at < text.length) parts.push(text.slice(at));
  return <>{parts}</>;
}

/**
 * Recherche dans le menu, disponible partout : icône dans l'en-tête, raccourci Ctrl+K (⌘K sur Mac) ou « / » hors d'un champ de saisie.
 * Seuls les écrans permis à la personne sont proposés. L'écran proposé est mis en évidence dans le menu latéral, puis reste marqué
 * quelques secondes après ouverture.
 */
export function MenuSearch() {
  const { t } = useTranslation();
  const { can } = usePermissions();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const keys = isMac() ? '⌘K' : 'Ctrl K';

  const entries = useMemo<Entry[]>(
    () => NAV_GROUPS.flatMap((g) => g.items.filter((i) => can(i.permission)).map((i) => ({ id: i.id, path: i.path, label: t(i.labelKey), group: t(g.labelKey), icon: i.icon }))),
    [can, t],
  );
  const hits = useMemo(() => searchMenu(entries, query), [entries, query]);
  const current = hits[Math.min(active, hits.length - 1)]?.entry;

  // Raccourcis : Ctrl/⌘ + K partout (sauf dans un éditeur de texte riche), « / » hors champ de saisie.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const el = e.target as HTMLElement | null;
      const typing = Boolean(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable));
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k' && !el?.isContentEditable) {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing) {
        e.preventDefault();
        setOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => { if (open) { setQuery(''); setActive(0); } }, [open]);
  useEffect(() => { setActive(0); }, [query]);
  // L'écran proposé est mis en évidence dans le menu latéral pendant la recherche.
  useEffect(() => { if (open && current) highlightNav(current.id); }, [open, current]);
  useEffect(() => {
    if (!open || !current) return;
    document.getElementById(`${listId}-${current.id}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, current, listId]);

  const close = (): void => { setOpen(false); highlightNav(null); };
  const choose = (entry: Entry | undefined): void => {
    if (!entry) return;
    setOpen(false);
    navigate(entry.path);
    highlightNav(entry.id, 3500);
  };
  const onInputKey = (e: React.KeyboardEvent): void => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (hits.length === 0 ? 0 : (a + 1) % hits.length)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (hits.length === 0 ? 0 : (a - 1 + hits.length) % hits.length)); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(current as Entry | undefined); }
  };

  const title = `${t('menuSearch.label')} (${keys})`;
  return (
    <>
      <Button variant="ghost" size="icon" aria-label={title} title={title} aria-keyshortcuts="Control+K Meta+K" onClick={() => setOpen(true)}>
        <Search aria-hidden className="size-5" />
      </Button>
      <Dialog open={open} onClose={close} ariaLabel={t('menuSearch.label')} showClose={false} guard={false}>
        <div className="space-y-3">
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={current ? `${listId}-${current.id}` : undefined}
              aria-label={t('menuSearch.label')}
              placeholder={t('menuSearch.placeholder')}
              autoComplete="off"
              className="ps-9"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onInputKey}
            />
          </div>
          <ul id={listId} role="listbox" aria-label={t('menuSearch.label')} className="max-h-80 space-y-0.5 overflow-y-auto">
            {hits.map(({ entry }, i) => {
              const Icon = (entry as Entry).icon;
              const selected = current?.id === entry.id;
              return (
                <li key={entry.id} id={`${listId}-${entry.id}`} role="option" aria-selected={selected}
                  onMouseMove={() => { if (i !== active) setActive(i); }} onClick={() => choose(entry as Entry)}
                  className={cn('flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm', selected && 'bg-primary-soft text-primary-ink')}>
                  <Icon aria-hidden className="size-5 shrink-0" />
                  <span className="min-w-0 flex-1 truncate"><Marked text={entry.label} query={query} /></span>
                  <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">{entry.group}</span>
                  {selected && <CornerDownLeft aria-hidden className="size-4 shrink-0 opacity-60" />}
                </li>
              );
            })}
            {hits.length === 0 && <li role="presentation" className="px-3 py-6 text-center text-sm text-muted-foreground">{t('menuSearch.empty', { q: query.trim() })}</li>}
          </ul>
          <p className="hidden text-xs text-muted-foreground sm:block">{t('menuSearch.hint')}</p>
        </div>
      </Dialog>
    </>
  );
}
