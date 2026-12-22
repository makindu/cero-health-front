import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/components/feedback/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FormField } from '@/components/forms/form-field';
import { Input } from '@/components/forms/controls';
import { BackupError, createBackup, getLocalDatabase, parseBackup, resetLocalData, restoreBackup } from '@/core/local';
import { ActionDialog } from '../finance/ActionDialog';

/** Mot à recopier pour confirmer (évite un clic par erreur). */
const CONFIRM_WORD = 'RECOMMENCER';

/**
 * Mode local seulement : efface toutes les données de cet appareil et repart comme au premier lancement.
 * Une sauvegarde peut être téléchargée juste avant. Rien n'est envoyé nulle part.
 */
export function LocalResetCard() {
  const { t } = useTranslation('administration');
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  // Fichier de sauvegarde choisi, déjà validé : rien n'est touché tant que l'utilisateur n'a pas confirmé.
  const [pending, setPending] = useState<{ text: string; createdAt: string; records: number } | null>(null);

  const pickFile = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    try {
      const text = await file.text();
      const backup = parseBackup(text);
      setPending({ text, createdAt: backup.createdAt, records: backup.counts.records });
    } catch (error) {
      toast({ tone: 'danger', title: error instanceof BackupError ? t(`localReset.importError.${error.code}`) : t('localReset.importError.unreadable') });
    } finally {
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const restore = async (): Promise<void> => {
    if (!pending) return;
    setBusy(true);
    try {
      await restoreBackup(await getLocalDatabase(), pending.text);
      window.location.reload();
    } catch {
      setBusy(false);
      toast({ tone: 'danger', title: t('localReset.importFailed') });
    }
  };

  const downloadBackup = async (): Promise<void> => {
    try {
      const backup = await createBackup(await getLocalDatabase());
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `cero-health-sauvegarde-${backup.createdAt.slice(0, 19).replace(/[:T]/g, '-')}.json`;
      link.click();
      URL.revokeObjectURL(url);
      toast({ tone: 'success', title: t('localReset.backupDone') });
    } catch {
      toast({ tone: 'danger', title: t('localReset.backupFailed') });
    }
  };

  const reset = async (): Promise<void> => {
    setBusy(true);
    try {
      await resetLocalData(await getLocalDatabase());
      // Recharge : caches, sélections et semis repartent de zéro.
      window.location.reload();
    } catch {
      setBusy(false);
      toast({ tone: 'danger', title: t('localReset.failed') });
    }
  };

  return (
    <Card title={t('localReset.title')} description={t('localReset.description')}>
      <ul className="mb-4 list-disc space-y-1 ps-5 text-sm text-muted-foreground">
        <li>{t('localReset.effectData')}</li>
        <li>{t('localReset.effectSeed')}</li>
        <li>{t('localReset.effectLocalOnly')}</li>
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => void downloadBackup()}>{t('localReset.backup')}</Button>
        <Button variant="outline" onClick={() => fileInput.current?.click()}>{t('localReset.import')}</Button>
        <input ref={fileInput} type="file" accept="application/json,.json" className="hidden" aria-label={t('localReset.import')} onChange={(e) => void pickFile(e.target.files?.[0])} />
        <Button variant="danger" onClick={() => { setWord(''); setOpen(true); }}>{t('localReset.action')}</Button>
      </div>
      <ActionDialog open={open} onClose={() => setOpen(false)} tone="danger" title={t('localReset.confirmTitle')} description={t('localReset.confirmBody')}
        submitLabel={t('localReset.confirmSubmit')} pending={busy} canSubmit={word.trim().toUpperCase() === CONFIRM_WORD} onSubmit={() => void reset()}>
        <FormField label={t('localReset.typeWord', { word: CONFIRM_WORD })} required>{(c) => <Input {...c} value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" />}</FormField>
      </ActionDialog>
      <ActionDialog open={pending !== null} onClose={() => setPending(null)} tone="danger" title={t('localReset.importTitle')}
        description={pending ? t('localReset.importBody', { date: new Date(pending.createdAt).toLocaleString(), count: pending.records }) : undefined}
        submitLabel={t('localReset.importSubmit')} pending={busy} onSubmit={() => void restore()}>
        <p className="text-sm text-muted-foreground">{t('localReset.importWarning')}</p>
      </ActionDialog>
    </Card>
  );
}
