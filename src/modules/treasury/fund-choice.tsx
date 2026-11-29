import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Select } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { queryKeys } from '@/core/api/query-client';
import { usePreferences } from '@/core/preferences/preferences-store';
import { apiTreasury, type FundBalance } from './treasury-api';

/**
 * Un caissier peut avoir PLUSIEURS caisses dans la même devise (« Caisse du matin », « Caisse de garde »…).
 * Avec une seule, rien n'est demandé ; avec plusieurs, il choisit celle qui encaisse, paie ou reçoit (la caisse par défaut est présélectionnée et visible).
 */

/** Mes caisses (cache partagé avec le livre de caisse). Liste vide tant que la réponse n'est pas là, ou si le serveur la refuse. */
export function useMyFunds(enabled = true): FundBalance[] {
  const { activeFacilityId } = usePreferences();
  const q = useQuery({ queryKey: queryKeys.scoped(activeFacilityId, 'treasury', 'my-funds'), queryFn: apiTreasury.myFunds, enabled, staleTime: 60_000, retry: false });
  return q.data ?? [];
}

/** Caisses d'une devise et caisse retenue : la choisie si elle existe encore, sinon la caisse par défaut. `value` reste vide s'il n'y a pas de choix à faire (moins de deux caisses). */
export function resolveFund(all: FundBalance[], currency: string, picked?: string): { funds: FundBalance[]; value: string } {
  const funds = all.filter((f) => f.currency === currency);
  if (funds.length < 2) return { funds, value: '' };
  const chosen = funds.find((f) => f.id === picked) ?? funds.find((f) => f.isDefault) ?? funds[0];
  return { funds, value: chosen ? chosen.id : '' };
}

export interface FundChoice { currency: string; funds: FundBalance[]; needs: boolean; value: string; fundId: string | undefined; set: (id: string) => void }

/** Choix d'une caisse pour une devise donnée (paiement, dépense, réception d'un versement). */
export function useFundChoice(currency: string, enabled = true): FundChoice {
  const all = useMyFunds(enabled);
  const [picked, setPicked] = useState('');
  const { funds, value } = resolveFund(all, currency, picked);
  const needs = funds.length > 1;

  return { currency, funds, needs, value, fundId: needs && value !== '' ? value : undefined, set: setPicked };
}

/** Argument facultatif à ajouter à un appel d'API : vide quand il n'y a pas de choix à faire (les appels restent inchangés). */
export const fundArg = (c: FundChoice): [string] | [] => (c.fundId ? [c.fundId] : []);

/** Liste déroulante des caisses d'une devise ; ne s'affiche que s'il y en a au moins deux. */
export function FundPicker({ funds, value, onChange, currency, label }: { funds: FundBalance[]; value: string; onChange: (id: string) => void; currency: string; label?: string }) {
  const { t } = useTranslation('finance');
  if (funds.length < 2) return null;

  return (
    <FormField label={label ?? t('fund.choose', { defaultValue: 'Caisse' })} required
      hint={t('fund.hint', { defaultValue: 'Vous avez plusieurs caisses en {{currency}} : choisissez celle qui est concernée.', currency })}>
      {(c) => (
        <Select {...c} value={value} onChange={(e) => onChange(e.target.value)}>
          {funds.map((f) => <option key={f.id} value={f.id}>{f.description}{f.isDefault ? ` (${t('fund.default', { defaultValue: 'par défaut' })})` : ''}</option>)}
        </Select>
      )}
    </FormField>
  );
}

export function FundSelect({ choice, label }: { choice: FundChoice; label?: string }) {
  return <FundPicker funds={choice.funds} value={choice.value} onChange={choice.set} currency={choice.currency} label={label} />;
}
