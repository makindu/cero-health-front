import { HeartHandshake } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useFormatters } from '@/core/i18n/useFormatters';
import { Can } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS as P } from '@/core/permissions/permissions';
import { RequestDialog, today } from './CaseDialogs';
import { isOpen, isRunning } from './case-rules';
import { SOCIAL_CASES_AVAILABLE, useCases } from './use-social-cases';

/** Raccourci de la fiche patient : état de sa prise en charge sociale, ou demande d'un cas social. Invisible hors mode local ou sans droit. */
export function PatientSocialCase({ patient }: { patient: { id: string; fullName: string } }) {
  if (!SOCIAL_CASES_AVAILABLE) return null;
  return <Can permission={P.socialCases.view}><Inner patient={patient} /></Can>;
}

function Inner({ patient }: { patient: { id: string; fullName: string } }) {
  const { t } = useTranslation('socialCases');
  const f = useFormatters();
  const list = useCases();
  const [asking, setAsking] = useState(false);
  const day = today();
  const mine = (list.data ?? []).filter((c) => c.patientId === patient.id);
  const running = mine.find((c) => isRunning(c, day));
  const open = mine.find((c) => isOpen(c, day));
  return (
    <>
      {running?.decision?.validTo
        ? <Link to="/social-cases" className="inline-flex"><StatusBadge tone="success" icon={HeartHandshake}>{t('patientBox.running', { date: f.date(running.decision.validTo) })}</StatusBadge></Link>
        : open
          ? <Link to="/social-cases" className="inline-flex"><StatusBadge tone="info" icon={HeartHandshake}>{t('patientBox.open', { number: open.number })}</StatusBadge></Link>
          : <Can permission={P.socialCases.request}><Button variant="outline" leftIcon={<HeartHandshake className="size-4" />} disabled={!list.isSuccess} onClick={() => setAsking(true)}>{t('patientBox.ask')}</Button></Can>}
      {asking && <RequestDialog fixedPatient={{ id: patient.id, name: patient.fullName }} onClose={() => setAsking(false)} />}
    </>
  );
}
