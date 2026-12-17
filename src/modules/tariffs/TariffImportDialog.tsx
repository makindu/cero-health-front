import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/badge';
import { FormField } from '@/components/forms/form-field';
import { Select } from '@/components/forms/controls';
import { SERVICE_CATEGORIES, type CatalogItem, type ServiceCategory } from '@/core/pricing/types';
import { XLSX_MIME, downloadBytes } from '../_shared/export/download';
import { buildXlsx } from '../_shared/export/xlsx';
import { readXlsx, XlsxReadError } from '../_shared/export/xlsx-read';
import { FileDropzone } from '../_shared/file-dropzone';
import { ActionDialog } from '../finance/ActionDialog';
import { finance } from '../finance/finance';
import { useFinanceMutation } from '../finance/use-finance';
import { usePatientCategories } from '../patients/category-data';
import { planTariffImport, type TariffPlan } from './tariff-sheet';

const fmt = (minor: number): string => (minor / 100).toFixed(2).replace('.', ',');
const SHOWN = 200;

/**
 * Importation d'un tarif depuis un classeur Excel : prestations (prix de référence) et grille (prix par catégorie de patients,
 * âge et période). Tout est vérifié et prévisualisé AVANT d'écrire ; une seule erreur bloque l'importation.
 */
export function TariffImportDialog({ existing, today, onClose }: { existing: readonly CatalogItem[]; today: string; onClose: () => void }) {
  const { t } = useTranslation('finance');
  const categories = usePatientCategories();
  const [defaultFamily, setDefaultFamily] = useState<ServiceCategory | ''>('');
  const [table, setTable] = useState<readonly (readonly string[])[] | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const run = useFinanceMutation(finance.importTariffs, { successTitle: t('tariffImport.done'), onDone: onClose });

  const plan: TariffPlan | null = table
    ? planTariffImport(table, existing, { defaultFamily: defaultFamily || undefined, patientCategories: categories.all.map((c) => ({ id: c.id, label: c.label })), today })
    : null;

  async function pick(file: File | undefined): Promise<void> {
    setTable(null);
    setReadError(null);
    setFileName(file?.name ?? '');
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name)) { setReadError(t('catalogImport.read.notXlsx')); return; }
    try {
      setTable(await readXlsx(new Uint8Array(await file.arrayBuffer())));
    } catch (e) {
      setReadError(t(`catalogImport.read.${e instanceof XlsxReadError ? e.code : 'notXlsx'}`));
    }
  }

  const template = (): void => {
    const header = ['code', 'designation', 'famille', 'prix', 'categorie_patient', 'age', 'unite', 'debut', 'fin'].map((h) => t(`tariffImport.col.${h}`));
    downloadBytes(`${t('tariffImport.templateFile')}.xlsx`, buildXlsx(t('tariffImport.templateSheet'), [header]), XLSX_MIME);
  };

  const items = plan?.items ?? [];
  const rules = plan?.rules ?? [];
  const errors = plan?.errors ?? [];
  const warnings = plan?.warnings ?? [];
  const changes = items.filter((i) => i.action !== 'unchanged');
  const ready = plan !== null && !plan.fatal && errors.length === 0 && (changes.length > 0 || rules.length > 0);
  return (
    <ActionDialog open wide onClose={onClose} title={t('tariffImport.title')} description={t('tariffImport.help')}
      submitLabel={t('tariffImport.submit', { items: changes.length, rules: rules.length })} pending={run.isPending} canSubmit={ready}
      onSubmit={() => run.mutate({
        items: changes.map((i) => ({ ...(i.id ? { id: i.id } : {}), code: i.code, label: i.label, category: i.category, price: i.price, ...(i.unit ? { unit: i.unit } : {}) })),
        rules: rules.map((r) => ({ itemCode: r.itemCode, price: r.price, validFrom: r.validFrom, ...(r.categoryId ? { categoryId: r.categoryId } : {}), ...(r.age ? { age: r.age } : {}), ...(r.validTo ? { validTo: r.validTo } : {}) })),
      })}>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-64 flex-1">
          <span className="mb-1 block text-sm font-medium">{t('catalogImport.file')}</span>
          <FileDropzone accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" fileName={fileName} title={t('catalogImport.drop.title')} hint={t('catalogImport.drop.hint')}
            browseLabel={t('catalogImport.drop.browse')} changeLabel={t('catalogImport.drop.change')} onFile={(f) => void pick(f)} />
        </div>
        <Button type="button" variant="outline" size="sm" onClick={template}>{t('catalogImport.template')}</Button>
      </div>
      <FormField label={t('tariffImport.defaultFamily')} hint={t('tariffImport.defaultFamilyHint')}>
        {(c) => (
          <Select {...c} value={defaultFamily} onChange={(e) => setDefaultFamily(e.target.value as ServiceCategory | '')}>
            <option value="">{t('tariffImport.familyNone')}</option>
            {SERVICE_CATEGORIES.map((x) => <option key={x} value={x}>{t(`category.${x}`)}</option>)}
          </Select>
        )}
      </FormField>
      <p className="text-xs text-muted-foreground">{t('tariffImport.columns')}</p>
      {readError && <p role="alert" className="text-sm font-medium text-danger-ink">{readError}</p>}
      {plan?.fatal && <p role="alert" className="text-sm font-medium text-danger-ink">{t(`tariffImport.fatal.${plan.fatal}`, { max: 2000 })}</p>}
      {plan && !plan.fatal && (
        <>
          <p className="text-sm" role="status">{t('tariffImport.summary', {
            file: fileName, created: items.filter((i) => i.action === 'create').length, updated: items.filter((i) => i.action === 'update').length,
            rules: rules.length, errors: errors.length, warnings: warnings.length,
          })}</p>
          {errors.length > 0 && (
            <div role="alert" className="rounded-card border border-border p-3 text-sm">
              <p className="mb-1 font-medium text-danger-ink">{t('catalogImport.errorsTitle')}</p>
              <ul className="max-h-48 list-disc space-y-0.5 overflow-y-auto ps-5">
                {errors.map((e, i) => <li key={`${e.row}-${i}`}>{t(`tariffImport.problem.${e.problem}`, { row: e.row, value: e.value ?? '' })}</li>)}
              </ul>
            </div>
          )}
          {warnings.length > 0 && (
            <div className="rounded-card border border-border p-3 text-sm">
              <p className="mb-1 font-medium">{t('tariffImport.warningsTitle')}</p>
              <ul className="max-h-40 list-disc space-y-0.5 overflow-y-auto ps-5">
                {warnings.map((w, i) => <li key={`${w.row}-${i}`}>{t(`tariffImport.warning.${w.kind}`, { row: w.row, value: w.value ?? '' })}</li>)}
              </ul>
            </div>
          )}
          {items.length > 0 && (
            <div className="max-h-72 overflow-y-auto">
              <table className="w-full text-xs">
                <caption className="mb-1 text-start font-medium">{t('tariffImport.previewItems')}</caption>
                <thead className="sticky top-0 bg-card"><tr><th className="text-start">{t('insurance.catalog.code')}</th><th className="text-start">{t('detail.item')}</th><th className="text-start">{t('insurance.catalog.category')}</th><th className="text-end">{t('insurance.catalog.price')}</th><th className="text-start ps-3">{t('columns.status')}</th></tr></thead>
                <tbody>
                  {items.slice(0, SHOWN).map((i) => (
                    <tr key={i.code}>
                      <td><code>{i.code}</code></td>
                      <td>{i.label}{i.unit ? <span className="text-muted-foreground"> · {i.unit}</span> : null}</td>
                      <td>{t(`category.${i.category}`)}</td>
                      <td className="text-end tabular-nums">{i.previousPrice !== undefined && i.previousPrice !== i.price ? `${fmt(i.previousPrice)} → ${fmt(i.price)}` : fmt(i.price)}</td>
                      <td className="ps-3"><StatusBadge tone={i.action === 'create' ? 'success' : i.action === 'update' ? 'info' : 'neutral'}>{t(`catalogImport.action.${i.action}`)}</StatusBadge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {items.length > SHOWN && <p className="mt-1 text-xs text-muted-foreground">{t('catalogImport.moreRows', { count: items.length - SHOWN })}</p>}
            </div>
          )}
          {rules.length > 0 && (
            <div className="max-h-72 overflow-y-auto">
              <table className="w-full text-xs">
                <caption className="mb-1 text-start font-medium">{t('tariffImport.previewRules')}</caption>
                <thead className="sticky top-0 bg-card"><tr><th className="text-start">{t('detail.item')}</th><th className="text-start">{t('tariffImport.patientCategory')}</th><th className="text-start">{t('tariffImport.age')}</th><th className="text-end">{t('insurance.catalog.price')}</th><th className="text-start ps-3">{t('tariffImport.validity')}</th></tr></thead>
                <tbody>
                  {rules.slice(0, SHOWN).map((r, i) => (
                    <tr key={`${r.row}-${i}`}>
                      <td>{r.itemLabel}</td>
                      <td>{r.categoryLabel ?? t('tariffImport.all')}</td>
                      <td>{r.age ? t(`tariffImport.ageValue.${r.age}`) : t('tariffImport.all')}</td>
                      <td className="text-end tabular-nums">{fmt(r.price)}</td>
                      <td className="ps-3">{r.validTo ? t('tariffImport.fromTo', { from: r.validFrom, to: r.validTo }) : t('tariffImport.from', { from: r.validFrom })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rules.length > SHOWN && <p className="mt-1 text-xs text-muted-foreground">{t('catalogImport.moreRows', { count: rules.length - SHOWN })}</p>}
            </div>
          )}
          {errors.length > 0 && <p className="text-xs text-muted-foreground">{t('catalogImport.fixFirst')}</p>}
        </>
      )}
    </ActionDialog>
  );
}
