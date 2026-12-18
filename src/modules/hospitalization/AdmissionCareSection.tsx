import { Syringe } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { DetailSection } from '../_shared/detail-view';
import { CareToGive } from '../nursing/CareToGive';
import { VitalsEntryButton } from '../nursing/VitalsEntryButton';
import { VitalsHistory } from '../nursing/VitalsHistory';
import { isActive, type Admission } from './hospital-rules';

/**
 * Soins et constantes d'un patient hospitalisé, sans quitter la fiche d'hospitalisation (mode local).
 * - « Soins à donner » : le MÊME tableau et les mêmes règles que l'onglet du dossier patient (une seule source : ce qui est donné ici
 *   apparaît là-bas et inversement), ouvert dans une grande fenêtre.
 * - Constantes vitales : saisie libre à la demande de l'infirmier ; l'historique est relu par le médecin dans cette fiche.
 *   Elles sont rattachées à l'hospitalisation (identifiant de l'admission).
 */
export function AdmissionCareSection({ admission }: { admission: Admission }) {
  const { t } = useTranslation('hospitalization');
  const [open, setOpen] = useState(false);
  const active = isActive(admission);
  return (
    <DetailSection title={t('careSection.title')}>
      <p className="mb-3 text-xs text-muted-foreground">{t('careSection.hint')}</p>
      {active && (
        <div className="mb-3 flex flex-wrap gap-2">
          <Button variant="outline" size="sm" leftIcon={<Syringe className="size-4" />} onClick={() => setOpen(true)}>{t('careSection.open')}</Button>
          <VitalsEntryButton entry={{ id: admission.id, patientId: admission.patientId }} />
        </div>
      )}
      <h4 className="mb-1 text-sm font-medium">{t('careSection.vitals')}</h4>
      <VitalsHistory entryId={admission.id} patientId={admission.patientId} />
      {open && (
        <Dialog open onClose={() => setOpen(false)} wide guard={false} title={t('careSection.open')} description={`${admission.number} — ${admission.patientName}`}>
          <CareToGive patientId={admission.patientId} />
        </Dialog>
      )}
    </DetailSection>
  );
}
