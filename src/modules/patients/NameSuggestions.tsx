import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { patientService, type Patient } from './data';
import { findNameMatches, normalizeName } from './duplicates';

/** Valeur retardée : la recherche ne part pas à chaque lettre. */
function useDelayed(value: string, ms: number): string {
  const [delayed, setDelayed] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDelayed(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return delayed;
}

const day = (iso: string): string => iso.split('-').reverse().join('/');

function Detail({ patient, onDismiss }: { patient: Patient; onDismiss: () => void }) {
  const { t } = useTranslation('patients');
  const rows: [string, string][] = [
    [t('fields.fileNumber'), patient.fileNumber],
    [t('fields.birthDate'), day(patient.birthDate)],
    [t('fields.phone'), patient.phone],
    [t('fields.address'), patient.address],
  ];
  return (
    <div className="mt-2 rounded-md border border-border bg-surface p-3">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link to={`/patients/${encodeURIComponent(patient.id)}`} className="inline-flex">
          <Button size="sm">{t('duplicates.suggestSame')}</Button>
        </Link>
        <Button size="sm" variant="outline" onClick={onDismiss}>{t('duplicates.suggestNotSame')}</Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{t('duplicates.suggestDraft')}</p>
    </div>
  );
}

/**
 * Sous le champ « Nom » : propose, pendant la saisie, les dossiers existants au nom semblable.
 * « Voir les détails » déplie le résumé SUR PLACE (aucun nouvel onglet : un utilisateur peu averti s'y perdrait) ;
 * l'utilisateur décide : « même patient » (ouvre son dossier, la saisie reste en brouillon) ou « pas le même ».
 * Ne bloque jamais la saisie ; si la recherche échoue, rien ne s'affiche.
 */
export function NameSuggestions({ value, selfId }: { value: string; selfId?: string }) {
  const { t } = useTranslation('patients');
  const typed = useDelayed(value, 300);
  const [openId, setOpenId] = useState<string | null>(null);
  const firstWord = normalizeName(typed).split(' ').find((w) => w.length >= 3) ?? '';
  const query = useQuery({
    queryKey: ['patients', 'name-suggest', firstWord],
    enabled: firstWord !== '',
    staleTime: 15_000,
    queryFn: () => patientService.list({ page: 1, perPage: 30, search: firstWord, filters: {}, sort: null }),
  });
  const matches = findNameMatches(typed, query.data?.rows ?? [], selfId).slice(0, 5);
  if (matches.length === 0) return null;
  return (
    <div role="status" className="mt-2 rounded-md border border-warning/50 bg-warning/10 p-3 text-sm">
      <p className="font-medium">{t('duplicates.suggestTitle')}</p>
      <ul className="mt-1 space-y-2">
        {matches.map((p) => (
          <li key={p.id}>
            <div className="flex flex-wrap items-center gap-x-2">
              <span>
                {p.fullName} · {p.sex} · {day(p.birthDate)}
              </span>
              <button type="button" className="underline" onClick={() => setOpenId(openId === p.id ? null : p.id)} aria-expanded={openId === p.id}>
                {t('duplicates.suggestView')}
              </button>
            </div>
            {openId === p.id && <Detail patient={p} onDismiss={() => setOpenId(null)} />}
          </li>
        ))}
      </ul>
    </div>
  );
}
