import { X } from 'lucide-react';
import { useEffect, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { clearDialogError, trackDialog, useDialogError } from './dialog-error';

/** Fenêtre de saisie simple : le contenu est fourni, la soumission est gérée par l'appelant. */
export function ActionDialog({ open, onClose, title, description, submitLabel, pending, canSubmit = true, tone = 'primary', wide, dirty, onCancel, onSubmit, children }: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  submitLabel: string;
  pending?: boolean;
  canSubmit?: boolean;
  tone?: 'primary' | 'danger';
  wide?: boolean | 'full';
  dirty?: boolean;
  /** Bouton « Annuler » explicite (abandon volontaire, ex. suppression du brouillon) ; par défaut : onClose. */
  onCancel?: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation('finance');
  const error = useDialogError();
  useEffect(() => { if (!open) return undefined; trackDialog(1); return () => trackDialog(-1); }, [open]);
  const go = (): void => { clearDialogError(); onSubmit(); };
  const submit = (e: FormEvent) => { e.preventDefault(); if (canSubmit && !pending) go(); };
  return (
    <Dialog open={open} onClose={onClose} title={title} description={description} wide={wide === 'full' ? 'form' : wide} dirty={dirty}
      footer={<>
        <Button variant="outline" onClick={onCancel ?? onClose}>{t('common.cancel')}</Button>
        <Button variant={tone === 'danger' ? 'danger' : 'primary'} loading={pending} disabled={!canSubmit} onClick={() => { if (canSubmit && !pending) go(); }}>{submitLabel}</Button>
      </>}>
      {error && (
        <div role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm text-danger">
          <p className="min-w-0 flex-1 font-medium">{error}</p>
          <button type="button" className="shrink-0 rounded p-0.5 hover:bg-danger/20" aria-label={t('common.close')} onClick={clearDialogError}><X className="size-4" /></button>
        </div>
      )}
      <form className="space-y-4" onSubmit={submit}>
        {children}
        {/* Touche Entrée : le bouton de validation est hors du formulaire, ce bouton invisible déclenche la soumission. */}
        <button type="submit" className="sr-only" tabIndex={-1} aria-hidden>{submitLabel}</button>
      </form>
    </Dialog>
  );
}
