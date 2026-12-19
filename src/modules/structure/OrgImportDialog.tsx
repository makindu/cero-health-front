import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/badge';
import { XLSX_MIME, downloadBytes } from '../_shared/export/download';
import { buildXlsx } from '../_shared/export/xlsx';
import { readXlsx, XlsxReadError } from '../_shared/export/xlsx-read';
import { FileDropzone } from '../_shared/file-dropzone';
import { ActionDialog } from '../finance/ActionDialog';
import { MAX_DEPTH, type OrgUnit } from './org-rules';
import { planOrgImport, type OrgPlan } from './org-sheet';
import { orgSource } from './org-service';
import { useHeadCandidates, useOrgMutation } from './use-structure';

const SHOWN = 200;

/** Importation de la structure depuis un classeur Excel (Code, Nom, Parent, Responsable). Tout est vérifié avant d'écrire. */
export function OrgImportDialog({ existing, onClose }: { existing: readonly OrgUnit[]; onClose: () => void }) {
  const { t } = useTranslation('administration');
  const [table, setTable] = useState<readonly (readonly string[])[] | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const candidates = useHeadCandidates();
  const plan: OrgPlan | null = table && candidates.isSuccess ? planOrgImport(table, existing, candidates.data) : null;
  const run = useOrgMutation(orgSource.importUnits, { successTitle: t('structure.done.import'), onDone: onClose });

  async function pick(file: File | undefined): Promise<void> {
    setTable(null);
    setReadError(null);
    setFileName(file?.name ?? '');
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name)) { setReadError(t('structure.import.read.notXlsx')); return; }
    try {
      setTable(await readXlsx(new Uint8Array(await file.arrayBuffer())));
    } catch (e) {
      const code = e instanceof XlsxReadError ? e.code : 'notXlsx';
      setReadError(t(code === 'unsupported' ? 'structure.import.read.unsupported' : code === 'empty' ? 'structure.import.read.empty' : code === 'tooLarge' ? 'structure.import.read.tooLarge' : 'structure.import.read.notXlsx'));
    }
  }
  const template = (): void => {
    const header = [t('structure.export.header.code'), t('structure.export.header.name'), t('structure.export.header.parent'), t('structure.export.header.head')];
    downloadBytes(`${t('structure.import.templateFile')}.xlsx`, buildXlsx(t('structure.export.sheet'), [header]), XLSX_MIME);
  };
  const rows = plan?.rows ?? [];
  const errors = plan?.errors ?? [];
  const changes = rows.filter((r) => r.action !== 'unchanged');
  const ready = plan !== null && !plan.fatal && errors.length === 0 && changes.length > 0;
  return (
    <ActionDialog open wide onClose={onClose} title={t('structure.import.title')} description={t('structure.import.help')} submitLabel={t('structure.import.submit', { count: changes.length })}
      pending={run.isPending} canSubmit={ready} onSubmit={() => run.mutate(rows.map(({ action: _a, ...r }) => { void _a; return r; }))}>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-64 flex-1">
          <FileDropzone accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" fileName={fileName} title={t('structure.import.drop.title')} hint={t('structure.import.drop.hint')}
            browseLabel={t('structure.import.drop.browse')} changeLabel={t('structure.import.drop.change')} onFile={(f) => void pick(f)} />
        </div>
        <Button type="button" variant="outline" size="sm" onClick={template}>{t('structure.import.template')}</Button>
      </div>
      <p className="text-xs text-muted-foreground">{t('structure.import.columns')}</p>
      {readError && <p role="alert" className="text-sm font-medium text-danger-ink">{readError}</p>}
      {plan?.fatal && <p role="alert" className="text-sm font-medium text-danger-ink">{t(`structure.import.fatal.${plan.fatal}`, { max: 2000 })}</p>}
      {plan && !plan.fatal && (
        <>
          <p className="text-sm" role="status">{t('structure.import.summary', { file: fileName, created: rows.filter((r) => r.action === 'create').length, updated: rows.filter((r) => r.action === 'update').length, errors: errors.length })}</p>
          {errors.length > 0 && (
            <div role="alert" className="rounded-card border border-border p-3 text-sm">
              <p className="mb-1 font-medium text-danger-ink">{t('structure.import.errorsTitle')}</p>
              <ul className="max-h-48 list-disc space-y-0.5 overflow-y-auto ps-5">
                {errors.map((e, i) => <li key={`${e.row}-${i}`}>{t(`structure.import.problem.${e.problem}`, { row: e.row, value: e.value ?? '', max: MAX_DEPTH })}</li>)}
              </ul>
              <p className="mt-2 text-xs text-muted-foreground">{t('structure.import.fixFirst')}</p>
            </div>
          )}
          {rows.length > 0 && (
            <div className="max-h-72 overflow-y-auto">
              <table className="w-full text-xs">
                <caption className="mb-1 text-start font-medium">{t('structure.import.preview')}</caption>
                <thead className="sticky top-0 bg-card"><tr><th className="text-start">{t('structure.columns.code')}</th><th className="text-start">{t('structure.columns.name')}</th><th className="text-start">{t('structure.columns.parent')}</th><th className="text-start">{t('structure.columns.status')}</th></tr></thead>
                <tbody>
                  {rows.slice(0, SHOWN).map((r) => (
                    <tr key={r.row}>
                      <td><code>{r.code}</code></td><td>{r.name}</td><td>{r.parentCode || '—'}</td>
                      <td><StatusBadge tone={r.action === 'create' ? 'success' : r.action === 'update' ? 'info' : 'neutral'}>{t(`structure.import.action.${r.action}`)}</StatusBadge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length > SHOWN && <p className="mt-1 text-xs text-muted-foreground">{t('structure.import.more', { count: rows.length - SHOWN })}</p>}
            </div>
          )}
        </>
      )}
    </ActionDialog>
  );
}
