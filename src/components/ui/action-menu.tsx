import { ChevronDown, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { buttonVariants, type ButtonVariant } from '@/components/ui/button';
import { useDismiss } from '@/hooks/useDismiss';
import { cn } from '@/utils/cn';

export interface MenuEntry {
  id: string;
  label: string;
  icon?: ReactNode;
  /** Précision affichée à droite (ex. « 4 » niveaux). */
  hint?: string;
  disabled?: boolean;
  /** Entrée absente (ex. droit manquant) : elle n'est pas affichée, et un groupe sans entrée visible disparaît. */
  hidden?: boolean;
  /** Ligne de séparation au-dessus de l'entrée. */
  separatorBefore?: boolean;
  onSelect?: () => void;
  /** Sous-menu : déplié sous l'entrée (pas de panneau flottant : lisible aussi au doigt et sur petit écran). */
  children?: readonly MenuEntry[];
}

const visible = (entries: readonly MenuEntry[]): MenuEntry[] =>
  entries.filter((e) => !e.hidden).map((e) => (e.children ? { ...e, children: visible(e.children) } : e)).filter((e) => !e.children || e.children.length > 0);

/**
 * Menu déroulant à actions, avec sous-menus dépliables. Clavier : flèches haut/bas pour parcourir, Début/Fin, Entrée ou Espace pour choisir,
 * Échap pour fermer. Se ferme au clic extérieur et après chaque action.
 */
export function ActionMenu({ label, trigger, items, align = 'end', variant = 'outline', className }: {
  /** Libellé accessible du bouton. */
  label: string;
  trigger: ReactNode;
  items: readonly MenuEntry[];
  align?: 'start' | 'end';
  variant?: ButtonVariant;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const close = useCallback(() => { setOpen(false); setExpanded(new Set()); }, []);
  useDismiss(root, open, close);
  const entries = visible(items);
  useEffect(() => { if (open) panel.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus(); }, [open]);
  if (entries.length === 0) return null;

  const move = (e: KeyboardEvent<HTMLDivElement>): void => {
    const all = [...(panel.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])];
    const at = all.indexOf(document.activeElement as HTMLElement);
    const go = (i: number): void => { e.preventDefault(); all[(i + all.length) % all.length]?.focus(); };
    if (e.key === 'ArrowDown') go(at + 1);
    else if (e.key === 'ArrowUp') go(at - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(all.length - 1);
  };
  const toggleGroup = (id: string): void => setExpanded((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const row = (entry: MenuEntry, depth: number): ReactNode => {
    const isGroup = Boolean(entry.children);
    const isOpen = expanded.has(entry.id);
    return (
      <div key={entry.id}>
        {entry.separatorBefore && <div role="separator" className="my-1 h-px bg-border" />}
        <button type="button" role="menuitem" disabled={entry.disabled} {...(isGroup ? { 'aria-haspopup': 'menu' as const, 'aria-expanded': isOpen } : {})}
          style={{ paddingInlineStart: `${12 + depth * 16}px` }}
          className="flex w-full items-center gap-2 rounded-md py-2 pe-3 text-start text-sm hover:bg-surface-muted focus-visible:bg-surface-muted focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
          onClick={() => { if (isGroup) toggleGroup(entry.id); else { close(); entry.onSelect?.(); } }}>
          {entry.icon && <span aria-hidden className="text-muted-foreground">{entry.icon}</span>}
          <span className="flex-1">{entry.label}</span>
          {entry.hint && <span className="text-xs text-muted-foreground">{entry.hint}</span>}
          {isGroup && (isOpen ? <ChevronDown aria-hidden className="size-4 text-muted-foreground" /> : <ChevronRight aria-hidden className="size-4 text-muted-foreground rtl:rotate-180" />)}
        </button>
        {isGroup && isOpen && <div role="group" aria-label={entry.label}>{entry.children!.map((c) => row(c, depth + 1))}</div>}
      </div>
    );
  };
  return (
    <div ref={root} className={cn('relative', className)}>
      <button type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => (open ? close() : setOpen(true))}
        className={buttonVariants(variant, 'md', 'gap-1.5')}>
        {trigger}<ChevronDown aria-hidden className="size-4" />
      </button>
      {open && (
        <div ref={panel} id={panelId} role="menu" aria-label={label} onKeyDown={move}
          className={cn('absolute z-30 mt-2 min-w-60 max-w-[calc(100vw-1.5rem)] rounded-card border border-border bg-surface p-1 text-foreground shadow-popover', align === 'end' ? 'end-0' : 'start-0')}>
          {entries.map((e) => row(e, 0))}
        </div>
      )}
    </div>
  );
}
