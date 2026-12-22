import { useQuery } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/components/feedback/toast';
import { Select } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { queryKeys } from '@/core/api/query-client';
import { usePreferences } from '@/core/preferences/preferences-store';
import { apiExpenses } from '../expenses/expenses-api';
import { readSupplyAccount, saveSupplyAccount } from '../expenses/supply-account';

/** Catégorie de dépense affectée aux dépenses créées automatiquement par les approvisionnements reçus (démo hors ligne : gardée sur l'appareil). */
export function SupplyExpenseSetting() {
  const { t } = useTranslation('administration');
  const toast = useToast();
  const { activeFacilityId } = usePreferences();
  const accounts = useQuery({ queryKey: queryKeys.scoped(activeFacilityId, 'expenses', 'accounts'), queryFn: apiExpenses.accounts, staleTime: 30_000 });
  const [saved, setSaved] = useState(readSupplyAccount);
  const [value, setValue] = useState(saved);
  const save = (): void => { saveSupplyAccount(value); setSaved(value); toast({ tone: 'success', title: t('autoExpenses.saved') }); };
  return (
    <Card title={t('autoExpenses.title')} description={t('autoExpenses.description')}
      actions={<Button size="sm" leftIcon={<Save className="size-4" />} disabled={value === saved} onClick={save}>{t('autoExpenses.save')}</Button>}>
      <div className="max-w-md">
        <FormField label={t('autoExpenses.field')} hint={accounts.isPending ? t('autoExpenses.loading') : t('autoExpenses.hint')}>
          {(c) => (
            <Select {...c} value={value} onChange={(e) => setValue(e.target.value)}>
              <option value="">{t('autoExpenses.none')}</option>
              {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          )}
        </FormField>
      </div>
    </Card>
  );
}
