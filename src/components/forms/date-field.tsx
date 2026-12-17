import { CalendarDays } from 'lucide-react';
import { useCallback, useRef, useState, type ChangeEvent, type ComponentProps, type FocusEvent, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/utils/cn';

/**
 * Champ date affiché TOUJOURS en jj/mm/aaaa, quel que soit le réglage régional de Windows ou du navigateur
 * (le champ natif suit ce réglage et affiche mm/jj/aaaa chez certains utilisateurs).
 * La valeur échangée avec le formulaire reste au format ISO « aaaa-mm-jj » : un champ date natif caché la porte,
 * si bien que react-hook-form, `value`/`onChange` et les règles métier fonctionnent comme avant.
 */

const MASK = /\D/g;

/** « 2026-11-14 » → « 14/11/2026 » ; toute autre valeur → vide. */
export function isoToDisplay(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

/** Saisie libre (chiffres, avec ou sans « / ») → « jj/mm/aaaa » progressif. */
export function maskDate(text: string): string {
  const d = text.replace(MASK, '').slice(0, 8);
  const parts = [d.slice(0, 2), d.slice(2, 4), d.slice(4, 8)].filter(Boolean);
  return parts.join('/');
}

/** « 14/11/2026 » → « 2026-11-14 » si c'est un jour réel du calendrier, sinon chaîne vide. */
export function displayToIso(text: string): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!m) return '';
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  const probe = new Date(year, month - 1, day);
  if (year < 1000 || probe.getFullYear() !== year || probe.getMonth() !== month - 1 || probe.getDate() !== day) return '';
  return `${m[3]}-${m[2]}-${m[1]}`;
}

const WRAPPED = Symbol('date-field-wrapped');
const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;

function assignRef<T>(ref: Ref<T> | undefined, node: T | null): void {
  if (typeof ref === 'function') ref(node);
  else if (ref) (ref as { current: T | null }).current = node;
}

const controlBase =
  'w-full rounded-md border border-border-strong bg-surface ps-3 pe-10 text-sm text-foreground placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-danger';

export function DateField({ className, ref, id, disabled, readOnly, placeholder, autoFocus, onBlur, ...rest }: ComponentProps<'input'>) {
  const { i18n } = useTranslation();
  const hiddenEl = useRef<HTMLInputElement | null>(null);
  const typing = useRef(false);
  const initial = String(rest.value ?? rest.defaultValue ?? '');
  const [text, setText] = useState(isoToDisplay(initial));

  // Le formulaire (reset, setValue, valeur contrôlée) écrit dans le champ caché : on répercute à l'affichage.
  const attach = useCallback(
    (node: HTMLInputElement | null) => {
      hiddenEl.current = node;
      assignRef(ref, node);
      if (!node) return;
      if ((node as unknown as Record<symbol, boolean>)[WRAPPED]) return;
      (node as unknown as Record<symbol, boolean>)[WRAPPED] = true;
      const own = Object.getOwnPropertyDescriptor(node, 'value');
      const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
      const get = own?.get ?? proto?.get;
      const set = own?.set ?? proto?.set;
      if (!get || !set) return;
      Object.defineProperty(node, 'value', {
        configurable: true,
        get() { return get.call(node) as string; },
        set(v: string) { set.call(node, v); setText(isoToDisplay(String(v ?? ''))); },
      });
      setText(isoToDisplay(node.value));
    },
    [ref],
  );

  const push = (iso: string): void => {
    const node = hiddenEl.current;
    if (!node || !nativeValueSetter || node.value === iso) return;
    typing.current = true;
    try {
      nativeValueSetter.call(node, iso);
      node.dispatchEvent(new Event('input', { bubbles: true }));
    } finally {
      typing.current = false;
    }
  };

  const onType = (e: ChangeEvent<HTMLInputElement>): void => {
    const masked = maskDate(e.target.value);
    setText(masked);
    push(displayToIso(masked));
  };

  const onPicked = (e: ChangeEvent<HTMLInputElement>): void => {
    if (!typing.current) setText(isoToDisplay(e.target.value));
    rest.onChange?.(e);
  };

  const openPicker = (): void => {
    try { hiddenEl.current?.showPicker(); } catch { /* navigateur sans sélecteur : la saisie au clavier reste possible */ }
  };

  const invalid = text.length === 10 && displayToIso(text) === '';
  const fr = i18n.language?.startsWith('fr');

  return (
    <div className={cn('relative', className)}>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        id={id}
        disabled={disabled}
        readOnly={readOnly}
        autoFocus={autoFocus}
        maxLength={10}
        placeholder={placeholder ?? (fr ? 'jj/mm/aaaa' : 'dd/mm/yyyy')}
        value={text}
        onChange={onType}
        onBlur={(e: FocusEvent<HTMLInputElement>) => {
          if (hiddenEl.current) onBlur?.({ ...e, target: hiddenEl.current, currentTarget: hiddenEl.current, type: 'blur' } as unknown as FocusEvent<HTMLInputElement>);
        }}
        aria-invalid={invalid || rest['aria-invalid'] ? true : undefined}
        aria-describedby={rest['aria-describedby']}
        className={cn(controlBase, 'h-10')}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled || readOnly}
        onClick={openPicker}
        aria-label={fr ? 'Ouvrir le calendrier' : 'Open calendar'}
        className="absolute end-1 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground disabled:opacity-50"
      >
        <CalendarDays aria-hidden className="size-4" />
      </button>
      <input
        {...rest}
        ref={attach}
        type="date"
        tabIndex={-1}
        aria-hidden
        disabled={disabled}
        onChange={onPicked}
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
        style={{ clipPath: 'inset(0 0 0 100%)' }}
      />
    </div>
  );
}
