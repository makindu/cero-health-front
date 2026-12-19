import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormField } from '@/components/forms/form-field';
import { Select } from '@/components/forms/controls';
import { ActionDialog } from '../finance/ActionDialog';
import { flattenTemplate, ORG_TEMPLATES } from './org-templates';
import { orgSource } from './org-service';
import { useOrgMutation } from './use-structure';

/** Point de départ : un modèle d'organigramme que l'établissement modifie ensuite. Réservé à une structure encore vide. */
export function TemplateDialog({ empty, onClose }: { empty: boolean; onClose: () => void }) {
  const { t, i18n } = useTranslation('administration');
  const [id, setId] = useState(ORG_TEMPLATES[0]?.id ?? '');
  const template = ORG_TEMPLATES.find((x) => x.id === id);
  const count = template ? flattenTemplate(template, i18n.language).length : 0;
  const run = useOrgMutation(() => orgSource.applyTemplate(id, i18n.language), { successTitle: t('structure.done.template'), onDone: onClose });
  return (
    <ActionDialog open onClose={onClose} title={t('structure.template.title')} description={t('structure.template.hint')} submitLabel={t('structure.template.apply')}
      pending={run.isPending} canSubmit={empty && template !== undefined} onSubmit={() => run.mutate(undefined)}>
      <FormField label={t('structure.template.choose')}>
        {(c) => (
          <Select {...c} value={id} onChange={(e) => setId(e.target.value)}>
            {ORG_TEMPLATES.map((x) => <option key={x.id} value={x.id}>{t(`structure.templates.${x.id}.name`)}</option>)}
          </Select>
        )}
      </FormField>
      {template && <p className="text-sm text-muted-foreground">{t(`structure.templates.${template.id}.desc`)} {t('structure.template.count', { count })}</p>}
      {template && <p className="text-sm">{t('structure.template.levels', { levels: template.levels[i18n.language === 'en' ? 'en' : 'fr'].join(' › ') })}</p>}
      {!empty && <p role="alert" className="text-sm font-medium text-danger-ink">{t('structure.template.notEmpty')}</p>}
    </ActionDialog>
  );
}
