import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Select } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ALL_RIGHTS_LEVELS, mergeRights } from './store-rights';
import { useDeposits, useScope } from './ApiStockPanels';
import { STORE_RIGHTS, storeRightsApi, type StoreRightCode } from './transfers-api';
import { useStoreMutation } from './use-stores';

/** Droits fins de chaque membre d'un magasin, en plus de son niveau de stock. Le chef et « tous » ont déjà tout. */
export function StoreRightsPanel() {
  const { t } = useTranslation('stores');
  const [depositId, setDepositId] = useState('');
  const deposits = useDeposits();
  const members = useQuery({ queryKey: useScope('rights-list', depositId), queryFn: () => storeRightsApi.list(depositId), enabled: depositId !== '', staleTime: 0 });
  const [draft, setDraft] = useState<Record<string, StoreRightCode[]>>({});
  useEffect(() => { setDraft(Object.fromEntries((members.data ?? []).map((m) => [m.userId, m.rights]))); }, [members.data]);
  const save = useStoreMutation(
    () => storeRightsApi.replace(depositId, (members.data ?? []).filter((m) => !ALL_RIGHTS_LEVELS.includes(m.level)).map((m) => ({ userId: m.userId, rights: draft[m.userId] ?? [] }))),
    { successTitle: t('api.rights.saved') },
  );
  return (
    <Card title={t('api.rights.title')} description={t('api.rights.intro')} className="mt-4">
      <div className="space-y-3 p-4">
        <FormField label={t('api.deposit')}>{(c) => <Select {...c} value={depositId} onChange={(e) => setDepositId(e.target.value)}><option value="">{t('api.choose')}</option>{(deposits.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>}</FormField>
        {depositId !== '' && (members.data ?? []).length === 0 && !members.isPending && <p className="text-sm text-muted-foreground">{t('api.rights.noMembers')}</p>}
        {(members.data ?? []).map((m) => {
          const full = ALL_RIGHTS_LEVELS.includes(m.level);
          return (
            <fieldset key={m.userId} className="rounded-md border border-border p-3">
              <legend className="px-1 text-sm font-medium">{m.name} <span className="font-normal text-muted-foreground">({t(`api.rights.level.${m.level}`, { defaultValue: m.level })})</span></legend>
              {full ? <p className="text-sm text-muted-foreground">{t('api.rights.allRights')}</p> : (
                <div className="grid gap-1 sm:grid-cols-2">
                  {STORE_RIGHTS.map((r) => {
                    const base = m.base.includes(r);
                    return (
                      <label key={r} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={base || (draft[m.userId] ?? []).includes(r)} disabled={base}
                          onChange={(e) => setDraft((all) => ({ ...all, [m.userId]: mergeRights(all[m.userId] ?? [], r, e.target.checked) }))} />
                        {t(`api.rights.codes.${r}`)}
                      </label>
                    );
                  })}
                </div>
              )}
            </fieldset>
          );
        })}
        {(members.data ?? []).length > 0 && <Button disabled={save.isPending} onClick={() => save.mutate(undefined)}>{t('common.save')}</Button>}
      </div>
    </Card>
  );
}
